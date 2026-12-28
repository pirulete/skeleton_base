import Link from "next/link"

import type { Locale } from "@/lib/i18n/config"
import { getDictionary } from "@/lib/i18n/dictionaries"
import type { NavigationData } from "@/lib/marketing/types"
import { APP_VERSION, BUILD_DATE } from "@/lib/constants/version"
import { LocaleSwitcher } from "./locale-switcher"

/**
 * Footer público server-driven: copyright + footerLinks desde settings (+ email
 * de contacto opcional) + switcher de idioma. Strings i18n vía dict `footer.*`;
 * los hrefs llegan ya localizados desde app/(public)/layout.
 */
export function MarketingFooter({
  navigation,
  contactEmail,
  locale,
}: {
  navigation: NavigationData
  contactEmail?: string
  locale: Locale
}) {
  const t = getDictionary(locale)
  return (
    <footer className="border-t border-border bg-muted/40">
      <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-4 py-8 sm:flex-row lg:px-8">
        <p className="text-sm text-muted-foreground">
          © {new Date().getFullYear()} {navigation.siteName || t.footer.siteNameFallback}
          {contactEmail && (
            <>
              {" · "}
              <a
                href={`mailto:${contactEmail}`}
                className="transition-colors hover:text-foreground"
              >
                {contactEmail}
              </a>
            </>
          )}
          {" · "}
          <span className="text-xs text-muted-foreground/70" data-testid="app-version">
            {APP_VERSION} · {BUILD_DATE}
          </span>
        </p>
        {navigation.footerLinks.length > 0 && (
          <nav aria-label={t.footer.legalLabel}>
            <ul className="flex flex-wrap items-center gap-6">
              {navigation.footerLinks.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}
        <LocaleSwitcher locale={locale} />
      </div>
    </footer>
  )
}
