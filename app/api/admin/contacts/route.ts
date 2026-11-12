import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { contactListQuerySchema } from "@/lib/validations/contacts";
import { listContactMessages } from "@/lib/db/queries/contacts";

export const runtime = "nodejs";

/**
 * GET /api/admin/contacts — bandeja paginada (guard `contacts.view`).
 * Shape idéntico a media: `{ contacts, total }` + query limit/offset/status.
 * Sin DELETE (historial por diseño, D8).
 */
export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "contacts.view");
    if (guardError) return guardError;

    const { searchParams } = new URL(request.url);
    const { limit, offset, status } = contactListQuerySchema.parse({
      limit: searchParams.get("limit") ?? undefined,
      offset: searchParams.get("offset") ?? undefined,
      status: searchParams.get("status") ?? undefined,
    });

    const { contacts, total } = await listContactMessages({ status, limit, offset });
    return NextResponse.json({ contacts, total }, { status: 200 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Query inválida", details: error.issues },
        { status: 400 }
      );
    }
    console.error("[admin/contacts] Error en GET:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
