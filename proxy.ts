/**
 * Proxy de i18n público (change 2026-10-31-i18n, Fase K — §2.1).
 *
 * Next 16: el file convention es `proxy.ts` (middleware.ts está deprecado y
 * renombrado — mismo runtime, misma API). Corre SOLO en `/en` y `/en/:path*`:
 * reescribe al route ES existente y comunica el locale vía header `x-locale`
 * (sobrescribiendo cualquier valor spoofed del cliente).
 *
 * Por diseño NO toca: `/`, rutas ES, `/api/**`, `/admin/**`, `/preview/*`,
 * `_next/*`, assets y `sw.js` (el matcher no los incluye → AC1/AC7 estructurales).
 * Sin cookies, sin redirects, sin lógica de auth (los guards viven en los
 * route handlers y en lib/auth/admin-guard.ts).
 */
import { NextResponse, type NextRequest } from "next/server";

import { X_LOCALE_HEADER } from "@/lib/i18n/config";
import { resolveProxyRewrite } from "@/lib/i18n/paths";

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const rewrite = resolveProxyRewrite(pathname, search);
  // El matcher solo entrega paths bajo /en; null = patología → pasa sin tocar.
  if (!rewrite) return NextResponse.next();

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(X_LOCALE_HEADER, rewrite.locale); // SOBRESCRIBE el spoof

  return NextResponse.rewrite(new URL(rewrite.target, request.url), {
    request: { headers: requestHeaders },
  });
}

export const config = {
  // Segmento exacto `en`: `/en-mexico` y `/enfoo` NO matchean (colisión de spec).
  matcher: ["/en", "/en/:path*"],
};
