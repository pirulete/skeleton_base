import { MarketingHeader } from "@/components/layout/header"
import { MarketingFooter } from "@/components/layout/footer"
import { GoogleTagManager } from "@/components/analytics/google-tag-manager"
import { getCachedNavigation } from "@/lib/marketing/cache"
import { getPublicDomainSettings } from "@/lib/marketing/domain-settings"
import { LocaleProvider } from "@/lib/i18n/locale-context"
import { localizePath } from "@/lib/i18n/paths"
import { getLocale } from "@/lib/i18n/server"
import type { Locale } from "@/lib/i18n/config"
import type { NavigationData } from "@/lib/marketing/types"

export const dynamic = "force-dynamic"

/** Prefija hrefs internos con `/en` si el locale lo pide (externos intactos). */
function localizeLinks(links: NavigationData["navLinks"], locale: Locale) {
  return links.map((link) => ({ ...link, href: localizePath(link.href, locale) }))
}

export default async function PublicLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const locale = await getLocale()
  const [navigation, domain] = await Promise.all([
    getCachedNavigation(locale),
    getPublicDomainSettings(),
  ])
  const localizedNavigation: NavigationData = {
    ...navigation,
    navLinks: localizeLinks(navigation.navLinks, locale),
    footerLinks: localizeLinks(navigation.footerLinks, locale),
  }

  return (
    <LocaleProvider locale={locale}>
      <div className="flex min-h-screen flex-col">
        <GoogleTagManager gtmId={domain.gtmId} />
        <MarketingHeader navigation={localizedNavigation} locale={locale} />
        <main className="flex-1">{children}</main>
        <MarketingFooter
          navigation={localizedNavigation}
          contactEmail={domain.contactEmail}
          locale={locale}
        />
      </div>
    </LocaleProvider>
  )
}
