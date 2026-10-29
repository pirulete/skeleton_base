import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { contactTriageSchema } from "@/lib/validations/contacts";
import {
  getContactMessageById,
  updateContactTriage,
} from "@/lib/db/queries/contacts";
import { auditUpdate, extractRequestContext } from "@/lib/audit/helpers";

export const runtime = "nodejs";

/**
 * PATCH /api/admin/contacts/[id] — triage (guard `contacts.view`).
 * Al menos 1 campo (status/notes, D5). Auditoría `contact_status_changed` con
 * valores viejos/nuevos. Sin DELETE (historial por diseño, D8).
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "contacts.view");
    if (guardError) return guardError;

    const { id } = await params;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Datos inválidos", details: [] },
        { status: 400 }
      );
    }

    const parsed = contactTriageSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: parsed.error.errors },
        { status: 400 }
      );
    }

    const found = await getContactMessageById(id);
    if (!found) {
      return NextResponse.json({ error: "Contacto no encontrado" }, { status: 404 });
    }

    const updated = await updateContactTriage(id, parsed.data);
    if (!updated) {
      return NextResponse.json({ error: "Contacto no encontrado" }, { status: 404 });
    }

    await auditUpdate(
      "contact_message",
      id,
      { status: found.status, notes: found.notes },
      { status: updated.status, notes: updated.notes },
      {
        userId: session!.user.id,
        metadata: { action: "contact_status_changed" },
        ...extractRequestContext(request),
      }
    );

    return NextResponse.json({ contact: updated }, { status: 200 });
  } catch (error) {
    console.error("[admin/contacts/[id]] Error en PATCH:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
