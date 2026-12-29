import { PublicShell } from "@/components/layout/public-shell"

export const dynamic = "force-dynamic"

/**
 * Layout de `/preview/[id]` (fix Fase 2.2, 2026-12-28).
 *
 * El preview vive FUERA del route group `(public)` a propósito: el boundary
 * `loading.tsx` del grupo hace que Next empiece a streamear el shell ANTES de
 * resolver `generateMetadata`, y el `notFound()` del guard se convertía en
 * **soft-404 (HTTP 200 + noindex)** en vez del 404 real que exige el contrato
 * (technical-design §2.2 / auth-impact §2). A/B verificado en local: con el
 * boundary → 200; sin él → 404.
 *
 * El chrome (header/footer/consent/GTM/JSON-LD) es el MISMO que el público —
 * vía `PublicShell` — así el preview sigue mostrando la página tal cual se
 * vería publicada (el E2E admin-preview aserte el header real).
 *
 * Nota: `/preview*` sigue excluido del rewrite i18n (proxy D8) y de los
 * sitemaps (RESERVED_SLUGS); mover la carpeta no cambia la URL.
 */
export default async function PreviewLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return <PublicShell>{children}</PublicShell>
}
