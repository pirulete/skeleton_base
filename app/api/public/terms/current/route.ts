import { NextResponse } from "next/server";
import { getCurrentTermsVersion } from "@/lib/db/queries/terms";

export const runtime = "nodejs";

/**
 * GET /api/public/terms/current — versión vigente sin auth (Fase N, §1.3, D11).
 * Degradación total: cualquier fallo (tabla no migrada, DB caída) responde
 * 200 `{ version: null }` — nunca 500. Cache de 5 min: publish es rarísimo y
 * el enforcement real (claim) lee DB directo.
 */
export async function GET() {
  const headers = { "Cache-Control": "public, s-maxage=300" };
  try {
    const version = await getCurrentTermsVersion();
    return NextResponse.json(
      {
        version: version
          ? {
              id: version.id,
              versionNumber: version.versionNumber,
              title: version.title,
              content: version.content,
              publishedAt: version.publishedAt,
            }
          : null,
      },
      { status: 200, headers }
    );
  } catch {
    return NextResponse.json({ version: null }, { status: 200, headers });
  }
}
