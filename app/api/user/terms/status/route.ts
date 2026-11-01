import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { guardUser } from "@/lib/auth/admin-guard";
import {
  getCurrentTermsVersion,
  requiresTermsAcceptance,
} from "@/lib/db/queries/terms";

export const runtime = "nodejs";

/**
 * GET /api/user/terms/status — estado propio de aceptación (Fase N, §1.2).
 * Graceful por diseño: TEMPORARY ⇒ `requiresAcceptance:false` (claim
 * semantics); sin versión publicada o con DB caída ⇒ `false` (try/catch
 * también en la query) — nunca 500.
 */
export async function GET() {
  const session = await auth();
  const guardError = guardUser(session);
  if (guardError) return guardError;

  try {
    if (session!.user.status !== "ACTIVE") {
      return NextResponse.json(
        { requiresAcceptance: false, currentVersion: null },
        { status: 200 }
      );
    }

    const required = await requiresTermsAcceptance(session!.user.id);
    const current = required ? await getCurrentTermsVersion() : null;

    return NextResponse.json(
      {
        requiresAcceptance: required,
        currentVersion: current
          ? {
              id: current.id,
              versionNumber: current.versionNumber,
              title: current.title,
              summary: current.summary,
              isBlocking: current.isBlocking,
              publishedAt: current.publishedAt,
            }
          : null,
      },
      { status: 200 }
    );
  } catch {
    return NextResponse.json(
      { requiresAcceptance: false, currentVersion: null },
      { status: 200 }
    );
  }
}
