import { validateUser } from "@/lib/auth/admin-guard"
import { redirectIfTermsPending } from "@/lib/auth/terms-guard"
import { HeaderWithNotifications } from "@/components/layout/header-with-notifications"
import { IdleTimeoutWrapper } from "@/components/auth/idle-timeout-wrapper"

export default async function AppLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const session = await validateUser()
  // Fase N (D6/D7): sin aceptar la versión vigente de T&C no hay área privada.
  redirectIfTermsPending(session)

  return (
    <div className="min-h-screen">
      <IdleTimeoutWrapper />
      <HeaderWithNotifications />
      {children}
    </div>
  )
}
