import { PublicShell } from "@/components/layout/public-shell"

export const dynamic = "force-dynamic"

/**
 * Layout del sitio público — solo envuelve el chrome compartido
 * (`components/layout/public-shell.tsx`), que también usa `/preview/[id]`
 * para conservar el header/footer reales sin heredar el boundary de
 * `loading.tsx` del grupo (ver `app/preview/layout.tsx`).
 */
export default async function PublicLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return <PublicShell>{children}</PublicShell>
}
