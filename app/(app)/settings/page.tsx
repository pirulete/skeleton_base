import Link from "next/link"
import { redirect } from "next/navigation"

import { auth } from "@/auth"
import { getUserById } from "@/lib/db/queries/auth"
import { AvatarEditor } from "@/components/settings/avatar-editor"
import { ProfileForm } from "@/components/settings/profile-form"
import { ThemeToggle } from "@/components/layout/theme-toggle"
import { Badge } from "@/components/ui/badge"

export const dynamic = "force-dynamic"

/**
 * Área de cuenta del usuario (fix Fase 2.5 — `/settings` mínima).
 * Guard: la sesión ya la valida `app/(app)/layout` (`validateUser` → TEMPORARY
 * o ACTIVE, nunca LOCKED); aquí solo se resuelve el usuario.
 * El email es inmutable desde profile (convención global) → solo lectura.
 */
export default async function SettingsPage() {
  const session = await auth()
  if (!session?.user?.id) redirect("/login")

  const user = await getUserById(session.user.id)
  if (!user) redirect("/login")

  const name = `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() || user.email

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
      <h1 className="text-3xl font-bold">Configuración</h1>
      <p className="mt-1 text-muted-foreground">Tu cuenta, tu foto y tu contraseña.</p>

      <section className="mt-8 rounded-lg border border-border p-6">
        <h2 className="text-lg font-semibold">Foto de perfil</h2>
        <p className="mb-4 text-sm text-muted-foreground">
          Se muestra en tu cuenta y en las notificaciones.
        </p>
        <AvatarEditor initialAvatarUrl={user.avatarUrl ?? null} name={name} />
      </section>

      <section className="mt-6 rounded-lg border border-border p-6">
        <h2 className="text-lg font-semibold">Perfil</h2>
        <p className="mb-4 text-sm text-muted-foreground">
          Nombre y teléfono (el email es inmutable desde aquí).
        </p>
        <ProfileForm
          initial={{
            firstName: user.firstName ?? "",
            lastName: user.lastName ?? "",
            phone: user.phone ?? "",
          }}
          canEdit={user.status === "ACTIVE"}
        />
      </section>

      <section className="mt-6 rounded-lg border border-border p-6">
        <h2 className="text-lg font-semibold">Apariencia</h2>
        <p className="mb-4 text-sm text-muted-foreground">
          El tema se guarda en este dispositivo (sin cuenta).
        </p>
        <ThemeToggle />
      </section>

      <section className="mt-6 rounded-lg border border-border p-6">
        <h2 className="text-lg font-semibold">Cuenta</h2>
        <dl className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-sm text-muted-foreground">Email</dt>
            <dd className="text-sm font-medium">{user.email}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">Rol</dt>
            <dd className="text-sm font-medium">
              <Badge variant="secondary">{user.role}</Badge>
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">Estado</dt>
            <dd className="text-sm font-medium">
              <Badge variant={user.status === "ACTIVE" ? "default" : "outline"}>
                {user.status}
              </Badge>
            </dd>
          </div>
        </dl>
        <p className="mt-4 text-sm text-muted-foreground">
          El email no se puede cambiar desde aquí.{" "}
          <Link href="/change-password" className="underline">
            Cambiar contraseña
          </Link>
        </p>
      </section>
    </main>
  )
}
