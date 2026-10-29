import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { blobDelete } from "@/lib/blob/client";
import { deleteFile, getFileById } from "@/lib/db/queries/files";
import { auditDelete, extractRequestContext } from "@/lib/audit/helpers";

export const runtime = "nodejs";

/**
 * DELETE /api/admin/media/[id] — borra blob → fila. Guard `media.manage`.
 * Si el borrado del blob falla → 502 y NO se borra la fila (retryable).
 * Borrado remoto es idempotente por URL (blob ya inexistente → ok).
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "media.manage");
    if (guardError) return guardError;

    const { id } = await params;
    const file = await getFileById(id);
    if (!file) {
      return NextResponse.json({ error: "Archivo no encontrado" }, { status: 404 });
    }

    if (file.blobUrl) {
      try {
        await blobDelete([file.blobUrl]);
      } catch (error) {
        console.error("[admin/media] Blob delete falló:", error);
        return NextResponse.json({ error: "Error al borrar en storage" }, { status: 502 });
      }
    }

    await deleteFile(id);

    await auditDelete(
      "uploaded_file",
      id,
      { filename: file.filename, blobUrl: file.blobUrl },
      { userId: session!.user.id, ...extractRequestContext(request) }
    );

    return NextResponse.json({ ok: true }, { status: 200 });
  } catch (error) {
    console.error("[admin/media/[id]] Error en DELETE:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
