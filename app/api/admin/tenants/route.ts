import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { tenantCreateSchema, tenantListQuerySchema } from "@/lib/validations/tenant";
import { createTenant, findTenantBySlug, listTenants } from "@/lib/db/queries/tenant-queries";
import { auditCreate, extractRequestContext } from "@/lib/audit/helpers";

export const runtime = "nodejs";

/** Violación UNIQUE del driver PG (slug duplicado) → 409. */
function isUniqueViolation(error: unknown): boolean {
  // drizzle-orm 0.45 envuelve el error del driver en DrizzleQueryError:
  // `code` vive en `.cause.code` (no en el error raíz).
  const err = error as { code?: string; cause?: { code?: string } } | null;
  return err?.code === "23505" || err?.cause?.code === "23505";
}

/**
 * GET /api/admin/tenants — listado paginado (guard `platform.tenants.manage`,
 * solo SUPER_ADMIN). El registro/CRUD de tenants es Fase Q.
 */
export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "platform.tenants.manage");
    if (guardError) return guardError;

    const { searchParams } = new URL(request.url);
    const { limit, offset } = tenantListQuerySchema.parse({
      limit: searchParams.get("limit") ?? undefined,
      offset: searchParams.get("offset") ?? undefined,
    });

    const { tenants, total } = await listTenants({ limit, offset });
    return NextResponse.json({ tenants, total }, { status: 200 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Query inválida", details: error.issues },
        { status: 400 }
      );
    }
    console.error("[admin/tenants] Error en GET:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}

/**
 * POST /api/admin/tenants — registra el tenant (201). Guard
 * `platform.tenants.manage`. 400 slug inválido/reservado, 409 slug duplicado
 * (pre-check + carrera 23505). Auditoría `tenant` en toda mutación.
 *
 * NOTA: el registro en `public.tenants` NO crea el schema Postgres — eso sigue
 * siendo `scripts/provision-tenant.ts` (el orden documentado es provision →
 * registro; inverso: el tenant queda registrado pero inoperativo = 404 al
 * resolver queries, nunca datos cross-tenant).
 */
export async function POST(request: NextRequest) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "platform.tenants.manage");
    if (guardError) return guardError;

    const body = await request.json().catch(() => null);
    const parsed = tenantCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: parsed.error.issues },
        { status: 400 }
      );
    }

    const existing = await findTenantBySlug(parsed.data.slug);
    if (existing) {
      return NextResponse.json({ error: "Ya existe un tenant con ese slug" }, { status: 409 });
    }

    const tenant = await createTenant(parsed.data);

    await auditCreate(
      "tenant",
      tenant.id,
      { slug: tenant.slug, name: tenant.name, status: tenant.status },
      { userId: session!.user.id, ...extractRequestContext(request) }
    );

    return NextResponse.json({ tenant }, { status: 201 });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return NextResponse.json({ error: "Ya existe un tenant con ese slug" }, { status: 409 });
    }
    console.error("[admin/tenants] Error en POST:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
