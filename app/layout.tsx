import type { Metadata, Viewport } from 'next'
import { Inter } from 'next/font/google'
import './globals.css'
import { Toaster } from "sonner"
import { getLocale } from "@/lib/i18n/server"
import { ogLocale } from "@/lib/i18n/seo"

const inter = Inter({
  subsets: ["latin"],
  variable: '--font-inter',
  display: 'swap',
})

// Root layout compartido por (public), (app) y admin: el locale resuelto por
// proxy.ts (header x-locale) setea <html lang> y og:locale (Fase K). Rutas sin
// header → 'es'. headers() opta a dynamic rendering: todas las rutas ya son
// force-dynamic/DB-driven (technical-design R6 — ACCEPTED).
export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale()
  return {
    metadataBase: new URL(process.env.NEXT_PUBLIC_BASE_URL || 'http://localhost:3000'),
    title: 'Mi Proyecto',
    description: 'Descripción del proyecto.',
    openGraph: { locale: ogLocale(locale) },
  }
}

export const viewport: Viewport = {
  themeColor: '#000000',
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const locale = await getLocale()
  return (
    <html lang={locale}>
      <body className={`${inter.variable} font-sans antialiased`}>
        <Toaster position="top-right" richColors />
        {children}
      </body>
    </html>
  )
}
