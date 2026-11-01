import apiSpec from "@/lib/api-docs/spec";

export const dynamic = "force-static";

/**
 * GET /api/docs — JSON OpenAPI servido desde el compose de `spec.ts`.
 * Port byte-fiel de StreetMove: force-static + CORS * + cache 1h.
 * Consumidor: la página `/api-docs` (swagger-ui por CDN) y cualquier
 * tooling externo que quiera el spec crudo.
 */
export async function GET() {
  return Response.json(apiSpec, {
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
    },
  });
}
