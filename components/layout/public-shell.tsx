import { cookies } from "next/headers"
import { MarketingHeader } from "@/components/layout/header"

import { MarketingFooter } from "@/components/layout/footer"
import { GoogleTagManager } from "@/components/analytics/google-tag-manager"
import { CookieConsent } from "@/components/analytics/cookie-consent"
import { getCachedNavigation } from "@/lib/marketing/cache"
import { DEFAULT_NAVIGATION } from "@/lib/marketing/types"
import { getPublicDomainSettings } from "@/lib/marketing/domain-settings"
import { buildWebSiteJsonLd } from "@/lib/marketing/json-ld"
import { getBaseUrl } from "@/lib/marketing/sitemap-builder"
import { JsonLd } from "@/components/marketing/json-ld"
import { getDictionary } from "@/lib/i18n/dictionaries"
import { LocaleProvider } from "@/lib/i18n/locale-context"
import { localizePath } from "@/lib/i18n/paths"
import { getLocale } from "@/lib/i18n/server"
import { CONSENT_COOKIE } from "@/lib/analytics/consent"
import type { Locale } from "@/lib/i18n/config"
import type { NavigationData } from "@/lib/marketing/types"

/** Prefija hrefs internos con `/en` si el locale lo pide (externos intactos). */
function localizeLinks(links: NavigationData["navLinks"], locale: Locale) {
  return links.map((link) => ({ ...link, href: localizePath(link.href, locale) }))
}

/**
 * Chrome público compartido (Fase 2.2, fix del preview): header + footer +
 * consent + GTM + JSON-LD, extraído de `app/(public)/layout.tsx` para que
 * `/preview/[id]` pueda viver FUERA del route group `(public)` y conservar su
 * contrato de 404 real (ver `app/preview/layout.tsx`).
 *
 * Degradación Fase 1.3: una caída de Neon no debe 500ar — se renderiza con la
 * navegación por defecto. GTM solo si el usuario aceptó cookies (D9).
 */
export async function PublicShell({ children }: { children: React.ReactNode }) {
  const locale = await getLocale()
  const [navigation, domain] = await Promise.all([
    getCachedNavigation(locale).catch((error: unknown) => {
      console.error("[public] navigation no disponible (DB caída):", error)
      return DEFAULT_NAVIGATION
    }),
    getPublicDomainSettings(),
  ])
  const consent = (await cookies()).get(CONSENT_COOKIE)?.value
  const localizedNavigation: NavigationData = {
    ...navigation,
    navLinks: localizeLinks(navigation.navLinks, locale),
    footerLinks: localizeLinks(navigation.footerLinks, locale),
  }
  // Fase 2.6: JSON-LD WebSite (genérico, derivado de siteName + base URL).
  const t = getDictionary(locale)
  const websiteJsonLd = buildWebSiteJsonLd({
    name: navigation.siteName || t.footer.siteNameFallback,
    url: getBaseUrl(),
    inLanguage: locale,
  })

  return (
    <LocaleProvider locale={locale}>
      <div className="flex min-h-screen flex-col">
        <GoogleTagManager gtmId={consent === "accepted" ? domain.gtmId : null} />
        <JsonLd data={websiteJsonLd} />
        <MarketingHeader navigation={localizedNavigation} locale={locale} />
        <main className="flex-1">{children}</main>
        <MarketingFooter
          navigation={localizedNavigation}
          contactEmail={domain.contactEmail}
          locale={locale}
        />
        <CookieConsent />
      </div>
    </LocaleProvider>
  )
}
