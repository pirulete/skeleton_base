import { NextRequest, NextResponse } from "next/server";

import { contactSchema } from "@/lib/marketing/schemas";
import { createContactMessage } from "@/lib/db/queries/contacts";
import { auditCreate, extractRequestContext } from "@/lib/audit/helpers";
import {
  checkPublicRateLimit,
  extractIP,
  rateLimitedResponse,
  rateLimitSuccessHeaders,
} from "@/lib/rate-limit";

export const runtime = "nodejs";

/**
 * POST /api/public/contact
 * Valida payload con Zod (name ≤100, email, message ≤2000) + rate limit por IP.
 * Persiste en `contact_messages` (status 'new') + audit CREATE con actor nulo
 * (best-effort: si el audit falla, se loguea y responde 200 igual).
 * Sin envío de email. 500 genérico si el INSERT falla (tabla ausente pre-migración).
 */
export async function POST(request: NextRequest) {
  const ip = extractIP(request);
  const rate = checkPublicRateLimit(ip);
  if (!rate.allowed) {
    return rateLimitedResponse(rate.resetTime);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Body inválido" }, { status: 400 });
  }

  const parsed = contactSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Datos inválidos" },
      { status: 400 }
    );
  }

  try {
    const created = await createContactMessage(parsed.data);
    try {
      await auditCreate(
        "contact_message",
        created.id,
        { name: created.name, email: created.email, status: created.status },
        extractRequestContext(request)
      );
    } catch (auditError) {
      // Best-effort: el mensaje ya quedó guardado; el audit no lo convierte en 500.
      console.error("[public/contact] audit falló (best-effort):", auditError);
    }
  } catch (insertError) {
    console.error("[public/contact] INSERT falló:", insertError);
    return NextResponse.json(
      { error: "Error interno del servidor" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    { ok: true },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        ...rateLimitSuccessHeaders(rate.remaining, rate.resetTime),
      },
    }
  );
}
