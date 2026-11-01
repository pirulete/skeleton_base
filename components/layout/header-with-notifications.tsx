"use client"

import { NotificationBadge } from "@/components/notifications/notification-badge"
import { SignOutButton } from "@/components/auth/sign-out-button"

/**
 * Header del área privada (client wrapper): título + badge de notificaciones.
 * El layout (server) lo renderiza para poder montar el badge client-side.
 */
export function HeaderWithNotifications() {
  return (
    <header className="border-b border-border px-6 py-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium">Área privada</p>
        <div className="flex items-center gap-2">
          <NotificationBadge />
          <SignOutButton />
        </div>
      </div>
    </header>
  )
}