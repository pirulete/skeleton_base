import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { sessionSettingsSchema } from "@/lib/validations/sessions";
import { getSessionConfig, updateSessionConfig } from "@/lib/db/queries/session-config";
import { auditSessionConfigUpdated, extractRequestContext } from "@/lib/audit/helpers";

export const runtime = "nodejs";

/** Fallback env cuando la query falla (nunca throw — patrón graceful). */
function envFallbackTtl(): number {
  return parseInt(process.env.SESSION_ACCESS_TOKEN_TTL || "15", 10);
}

/**
 * GET /api/admin/session-settings — TTL global de sesión (guard `users.manage`,
 * Fase O E4). Wrapper de `getSessionConfig()`: fila o fallback env; DB caída
 * ⇒ fallback env (nunca 500).
 */
export async function GET() {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "users.manage");
    if (guardError) return guardError;

    let settings;
    try {
      settings = await getSessionConfig();
    } catch {
      settings = { accessTokenTtl: envFallbackTtl() };
    }

    return NextResponse.json(settings, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[admin/session-settings] Error en GET:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}

/**
 * PUT /api/admin/session-settings — upsert del TTL (1..1440 min, guard
 * `users.manage`, Fase O E4). Audit SESSION_CONFIG_UPDATED con from/to.
 * El cambio surte efecto en la próxima sliding-window del usuario.
 */
export async function PUT(request: NextRequest) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "users.manage");
    if (guardError) return guardError;

    const parsed = sessionSettingsSchema.safeParse(
      await request.json().catch(() => null)
    );
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: parsed.error.errors },
        { status: 400 }
      );
    }

    const previous = await getSessionConfig();
    const settings = await updateSessionConfig({
      accessTokenTtl: parsed.data.accessTokenTtl,
    });

    await auditSessionConfigUpdated(
      { from: previous.accessTokenTtl, to: parsed.data.accessTokenTtl },
      { userId: session!.user.id, ...extractRequestContext(request) }
    );

    return NextResponse.json(
      { ok: true, settings: { accessTokenTtl: settings[0].accessTokenTtl } },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Datos inválidos", details: error.errors },
        { status: 400 }
      );
    }
    console.error("[admin/session-settings] Error en PUT:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
