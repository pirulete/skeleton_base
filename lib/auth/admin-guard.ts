import { auth } from "@/auth"
import { redirect } from "next/navigation"
import { NextResponse } from "next/server"
import { hasCapability, type Capability } from "@/lib/auth/role-utils"

/**
 * Guard de página del área privada `(app)`.
 * Nunca permite LOCKED.
 */
export async function validateUser() {
  const session = await auth()

  if (!session) {
    redirect("/login")
  }

  if (session.user.status === 'LOCKED') {
    redirect("/login")
  }

  return session
}

/**
 * Guard de página del back-office. Acepta SUPER_ADMIN | ADMIN | EDITOR según
 * la capacidad pedida (default `admin.access`).
 * - sin sesión / LOCKED → /login
 * - sin capacidad / no ACTIVE → /dashboard
 */
export async function validateAdmin(capability: Capability = 'admin.access') {
  const session = await auth()

  if (!session) {
    redirect("/login")
  }

  if (session.user.status === 'LOCKED') {
    redirect("/login")
  }

  // Todas las capacidades de la matriz son subconjuntos de ADMIN_ROLES:
  // hasCapability(role, capability) implica isAdminRole.
  if (
    session.user.status !== 'ACTIVE' ||
    !hasCapability(session.user.role, capability)
  ) {
    console.warn(
      `[Security] Acceso administrativo bloqueado para ${session.user.email} ` +
      `(role=${session.user.role}, status=${session.user.status}, capability=${capability})`
    )
    redirect("/dashboard")
  }

  return session
}

/** API user: 401 sin sesión, 403 LOCKED. Permite TEMPORARY y ACTIVE. */
export function guardUser(session: any): NextResponse | null {
  if (!session?.user?.id) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  }
  if (session.user.status === 'LOCKED') {
    return NextResponse.json({ error: "No autorizado" }, { status: 403 })
  }
  return null
}

/**
 * API admin: 401 sin sesión, 403 sin rol/capacidad/estado.
 * Default `admin.access` → los 3 roles (retrocompatible con los handlers
 * marketing que llaman `guardAdmin(session)`); los endpoints no-content deben
 * pasar su capacidad explícita (`marketing.settings`, `notifications.manage`).
 */
export function guardAdmin(session: any, capability: Capability = 'admin.access'): NextResponse | null {
  if (!session?.user?.id) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  }
  // Todas las capacidades de la matriz son subconjuntos de ADMIN_ROLES:
  // hasCapability(role, capability) implica isAdminRole.
  if (
    session.user.status !== 'ACTIVE' ||
    !hasCapability(session.user.role, capability)
  ) {
    return NextResponse.json({ error: "No autorizado" }, { status: 403 })
  }
  return null
}
