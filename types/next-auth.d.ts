import { DefaultSession } from "next-auth"

declare module "next-auth" {
  interface Session {
    user: {
      id: string
      firstName: string
      lastName: string
      status: string
      role: string
      phone?: string
      avatarUrl?: string | null
      requiresTermsAcceptance?: boolean
      /** Fase M (D1): TEMPORARY + email verificado ⇒ cambio de password forzado. */
      mustChange?: boolean
    } & DefaultSession["user"]
  }

  interface User {
    id?: string
    firstName?: string
    lastName?: string
    phone?: string
    status?: string
    role?: string
    avatarUrl?: string | null
    /** Fase M (D1): columna de la DB usada para derivar mustChangePassword. */
    emailVerifiedAt?: Date | null
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id?: string
    firstName?: string
    lastName?: string
    status?: string
    role?: string
    avatarUrl?: string | null
    requiresTermsAcceptance?: boolean
    /** Fase M (D1): claim derivado (TEMPORARY && emailVerifiedAt != null). */
    mustChangePassword?: boolean
  }
}
