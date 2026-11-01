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
 * Guard del endpoint `POST /api/user/change-password` (Fase M, §2.7).
 * Semántica: TEMPORARY **verificado** permitido (password temporal de admin),
 * ACTIVE permitido (cambio voluntario), LOCKED denegado.
 * - sin sesión → 401; LOCKED → 403; TEMPORARY sin verificar → 403 (su flujo
 *   es `/verify-email`, no el cambio de password).
 * `mustChange` es la señal de "verificado" sin tocar la DB de nuevo: es el
 * claim derivado D1 (`TEMPORARY && emailVerifiedAt != null`), recalculado
 * por request en el callback `jwt`.
 * Exportado para el route handler (no aplica a `/api/admin/*`: esos guards
 * exigen ACTIVE y un usuario con claim es TEMPORARY → 403 de todos modos).
 */
export function validatePasswordChange(session: any): NextResponse | null {
  if (!session?.user?.id) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  }
  if (session.user.status === 'LOCKED') {
    return NextResponse.json({ error: "No autorizado" }, { status: 403 })
  }
  if (session.user.status === 'TEMPORARY' && session.user.mustChange !== true) {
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
