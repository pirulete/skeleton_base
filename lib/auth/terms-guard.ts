/**
 * Terms guard (Fase N, D6/D7) — exige la aceptación de la versión vigente de
 * T&C (claim `session.user.requiresTermsAcceptance`, recalculado por request en
 * el callback jwt contra `requiresTermsAcceptance()`).
 *
 * Dos consumos (contrato §2.3):
 * - `guardTermsAccepted(session)` → NextResponse 401/403 para route handlers
 *   (JSON, consumo futuro/API — el enforcement real de Fase N es el redirect).
 * - `redirectIfTermsPending(session)` → `redirect("/terminos-y-condiciones")`
 *   server-side en los layouts `(app)` y `admin` (no bypasseable por JS; el
 *   admin también acepta, sin bypass). Los layouts lo invocan (@app-engineer).
 * El claim solo es true para ACTIVE, así que TEMPORARY/LOCKED nunca redirigen.
 */
import { NextResponse } from "next/server";
import { redirect } from "next/navigation";
import type { Session } from "next-auth";

export function guardTermsAccepted(session: Session | null): NextResponse | null {
  if (!session?.user?.id) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  if (session.user.requiresTermsAcceptance === true) {
    return NextResponse.json(
      { error: "Debe aceptar los Términos y Condiciones", code: "TERMS_ACCEPTANCE_REQUIRED" },
      { status: 403 }
    );
  }
  return null;
}

/** Redirige a la página pública de T&C si el claim está activo; si no, null. */
export function redirectIfTermsPending(session: Session | null): never | null {
  if (session?.user?.requiresTermsAcceptance === true) {
    redirect("/terminos-y-condiciones");
  }
  return null;
}
