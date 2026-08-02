import { validateUser } from "@/lib/auth/admin-guard"

export default async function AppLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  await validateUser()

  return (
    <div className="min-h-screen">
      <header className="border-b border-border px-6 py-3">
        <p className="text-sm font-medium">Área privada</p>
      </header>
      {children}
    </div>
  )
}
