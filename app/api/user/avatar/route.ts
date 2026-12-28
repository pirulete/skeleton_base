import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { auth } from "@/auth";
import { guardUser } from "@/lib/auth/admin-guard";
import { getUserById, updateUserAvatar } from "@/lib/db/queries/auth";
import { blobDelete, blobPut, isBlobConfigured } from "@/lib/blob/client";
import { avatarUploadSchema } from "@/lib/validations/avatar";
import {
  auditAvatarDeleted,
  auditAvatarUploaded,
  extractRequestContext,
} from "@/lib/audit/helpers";

export const runtime = "nodejs";

/**
 * Pathname server-side (nunca input del cliente → sin path traversal):
 * avatars/{userId}/{uuid}.{ext}
 */
function avatarPathname(userId: string, mime: string): string {
  const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
  return `avatars/${userId}/${randomUUID()}.${ext}`;
}

/**
 * POST /api/user/avatar — sube o reemplaza la foto de perfil (Fase 2.5).
 * El archivo llega YA comprimido del client (canvas ≤150×150 ≈ <30KB).
 * Flujo: validación → blobPut → UPDATE DB → (borrado fire-and-forget del
 * avatar previo) → audit. Si el UPDATE falla, el blob nuevo se elimina
 * (rollback). 503 si no hay storage configurado (degradado, patrón media).
 */
export async function POST(request: NextRequest) {
  try {
    const session = await auth();
    const guard = guardUser(session);
    if (guard) return guard;

    if (!isBlobConfigured()) {
      return NextResponse.json(
        { error: "Storage no configurado (BLOB_READ_WRITE_TOKEN)" },
        { status: 503 }
      );
    }

    const formData = await request.formData();
    const file = formData.get("file");
    const parsed = avatarUploadSchema.safeParse({ file });
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Datos inválidos" },
        { status: 400 }
      );
    }

    const userId = session!.user.id as string;
    const { ipAddress, userAgent } = extractRequestContext(request);
    const currentUser = await getUserById(userId);
    const previousUrl = currentUser?.avatarUrl ?? null;

    const buffer = Buffer.from(await parsed.data.file.arrayBuffer());
    let avatarUrl: string | undefined;
    try {
      const uploaded = await blobPut(avatarPathname(userId, parsed.data.file.type), buffer, parsed.data.file.type);
      avatarUrl = uploaded.url;
      await updateUserAvatar(userId, avatarUrl);
    } catch (error) {
      // Rollback: si falló el UPDATE, eliminar el blob recién subido.
      if (avatarUrl) await blobDelete([avatarUrl]).catch(() => undefined);
      console.error("[avatar] upload fallido:", error);
      return NextResponse.json({ error: "Error al guardar la foto" }, { status: 500 });
    }

    // Cleanup del avatar anterior — fire-and-forget, nunca rompe la mutación.
    if (previousUrl && previousUrl !== avatarUrl) {
      blobDelete([previousUrl]).catch(() => {
        console.error("[avatar] no se pudo eliminar el blob previo:", previousUrl);
      });
    }

    await auditAvatarUploaded(userId, avatarUrl, { ipAddress, userAgent });
    return NextResponse.json({ avatarUrl }, { status: 200 });
  } catch (error) {
    console.error("[avatar] Error en POST:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}

/**
 * DELETE /api/user/avatar — elimina la foto de perfil. Idempotente:
 * sin avatar previo → 200 igual (auditoría con oldValues null).
 */
export async function DELETE(request: NextRequest) {
  try {
    const session = await auth();
    const guard = guardUser(session);
    if (guard) return guard;

    const userId = session!.user.id as string;
    const { ipAddress, userAgent } = extractRequestContext(request);
    const currentUser = await getUserById(userId);
    const oldAvatarUrl = currentUser?.avatarUrl ?? null;

    await updateUserAvatar(userId, null);

    if (oldAvatarUrl) {
      blobDelete([oldAvatarUrl]).catch(() => {
        console.error("[avatar] no se pudo eliminar el blob al borrar la foto:", oldAvatarUrl);
      });
    }

    await auditAvatarDeleted(userId, oldAvatarUrl, { ipAddress, userAgent });
    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    console.error("[avatar] Error en DELETE:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
