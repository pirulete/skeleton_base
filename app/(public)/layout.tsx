import { MarketingHeader } from "@/components/layout/header"
import { MarketingFooter } from "@/components/layout/footer"
import { GoogleTagManager } from "@/components/analytics/google-tag-manager"
import { getCachedNavigation } from "@/lib/marketing/cache"
import { getPublicDomainSettings } from "@/lib/marketing/domain-settings"

export const dynamic = "force-dynamic"

export default async function PublicLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const [navigation, domain] = await Promise.all([
    getCachedNavigation(),
    getPublicDomainSettings(),
  ])

  return (
    <div className="flex min-h-screen flex-col">
      <GoogleTagManager gtmId={domain.gtmId} />
      <MarketingHeader navigation={navigation} />
      <main className="flex-1">{children}</main>
      <MarketingFooter navigation={navigation} contactEmail={domain.contactEmail} />
    </div>
  )
}
