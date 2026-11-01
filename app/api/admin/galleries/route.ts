import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { galleryCreateSchema, galleryListQuerySchema } from "@/lib/validations/galleries";
import { createGallery, listGalleries } from "@/lib/db/queries/galleries";
import { invalidateForEntity, revalidateMarketing } from "@/lib/marketing/cache";
import { auditCreate, extractRequestContext } from "@/lib/audit/helpers";

export const runtime = "nodejs";

/** Violación UNIQUE del driver PG (key duplicada) → 409. */
function isUniqueViolation(error: unknown): boolean {
  // drizzle-orm 0.45 envuelve el error del driver en DrizzleQueryError:
  // `code` vive en `.cause.code` (no en el error raíz).
  const err = error as { code?: string; cause?: { code?: string } } | null;
  return err?.code === "23505" || err?.cause?.code === "23505";
}

/**
 * GET /api/admin/galleries — listado paginado (guard `galleries.manage`).
 * Solo toca DB: funciona con storage sin configurado.
 */
export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "galleries.manage");
    if (guardError) return guardError;

    const { searchParams } = new URL(request.url);
    const { limit, offset, search } = galleryListQuerySchema.parse({
      limit: searchParams.get("limit") ?? undefined,
      offset: searchParams.get("offset") ?? undefined,
      search: searchParams.get("search") ?? undefined,
    });

    const { galleries, total } = await listGalleries({ limit, offset, search });
    return NextResponse.json({ galleries, total }, { status: 200 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Query inválida", details: error.errors },
        { status: 400 }
      );
    }
    console.error("[admin/galleries] Error en GET:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}

/**
 * POST /api/admin/galleries — crea galería (guard `galleries.manage`).
 * key duplicada (23505) → 409. Auditoría `gallery` + revalidate de tags.
 */
export async function POST(request: NextRequest) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "galleries.manage");
    if (guardError) return guardError;

    const body = await request.json().catch(() => null);
    const parsed = galleryCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: parsed.error.errors },
        { status: 400 }
      );
    }

    const gallery = await createGallery(parsed.data);

    await auditCreate(
      "gallery",
      gallery.id,
      { key: gallery.key, name: gallery.name, description: gallery.description },
      { userId: session!.user.id, ...extractRequestContext(request) }
    );

    revalidateMarketing(invalidateForEntity("gallery", gallery.key));

    return NextResponse.json({ gallery }, { status: 201 });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return NextResponse.json({ error: "Ya existe una galería con esa key" }, { status: 409 });
    }
    console.error("[admin/galleries] Error en POST:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
