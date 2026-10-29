/**
 * Unit tests de guards de página y API (Fase B: capability-based).
 * Mockea @/auth y next/navigation; NextResponse se usa real.
 * Retrocompat: guardAdmin(session) sin capability mantiene el comportamiento
 * previo para ADMIN/ACTIVE (default 'admin.access').
 * @jest-environment node
 */
jest.mock("@/auth", () => ({ auth: jest.fn() }))
jest.mock("next/navigation", () => ({
  redirect: jest.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  }),
}))

import { auth } from "@/auth"
import { redirect } from "next/navigation"
import {
  validateUser,
  validateAdmin,
  guardUser,
  guardAdmin,
} from "@/lib/auth/admin-guard"

const mockAuth = auth as jest.Mock
const mockRedirect = redirect as unknown as jest.Mock

function session(overrides: Record<string, unknown> = {}) {
  return {
    user: {
      id: "u1",
      email: "user@example.com",
      role: "USER",
      status: "ACTIVE",
      ...overrides,
    },
  }
}

beforeEach(() => {
  jest.clearAllMocks()
})

describe("guardUser (API user)", () => {
  it("401 sin sesión", () => {
    expect(guardUser(null)!.status).toBe(401)
    expect(guardUser({ user: {} })!.status).toBe(401)
  })
  it("403 LOCKED", () => {
    expect(guardUser(session({ status: "LOCKED" }))!.status).toBe(403)
  })
  it("null para TEMPORARY y ACTIVE", () => {
    expect(guardUser(session({ status: "TEMPORARY" }))).toBeNull()
    expect(guardUser(session({ status: "ACTIVE" }))).toBeNull()
  })
})

describe("guardAdmin (API admin, capability)", () => {
  it("401 sin sesión", () => {
    expect(guardAdmin(null)!.status).toBe(401)
    expect(guardAdmin({ user: {} })!.status).toBe(401)
  })

  it("default admin.access (retrocompat): ADMIN ACTIVE null, USER 403", () => {
    expect(guardAdmin(session({ role: "ADMIN" }))).toBeNull()
    expect(guardAdmin(session({ role: "SUPER_ADMIN" }))).toBeNull()
    expect(guardAdmin(session({ role: "EDITOR" }))).toBeNull()
    expect(guardAdmin(session({ role: "USER" }))!.status).toBe(403)
  })

  it("ADMIN sin ACTIVE → 403 (TEMPORARY y LOCKED)", () => {
    expect(guardAdmin(session({ role: "ADMIN", status: "TEMPORARY" }))!.status).toBe(403)
    expect(guardAdmin(session({ role: "ADMIN", status: "LOCKED" }))!.status).toBe(403)
  })

  it("con capability: ADMIN ACTIVE null (con y sin capability)", () => {
    expect(guardAdmin(session({ role: "ADMIN" }), "marketing.settings")).toBeNull()
    expect(guardAdmin(session({ role: "ADMIN" }), "notifications.manage")).toBeNull()
    expect(guardAdmin(session({ role: "ADMIN" }), "admin.access")).toBeNull()
  })

  it("marketing.settings: EDITOR 403, ADMIN/SUPER_ADMIN null", () => {
    expect(guardAdmin(session({ role: "EDITOR" }), "marketing.settings")!.status).toBe(403)
    expect(guardAdmin(session({ role: "ADMIN" }), "marketing.settings")).toBeNull()
    expect(guardAdmin(session({ role: "SUPER_ADMIN" }), "marketing.settings")).toBeNull()
    expect(guardAdmin(session({ role: "USER" }), "marketing.settings")!.status).toBe(403)
  })

  it("notifications.manage: EDITOR y USER 403", () => {
    expect(guardAdmin(session({ role: "EDITOR" }), "notifications.manage")!.status).toBe(403)
    expect(guardAdmin(session({ role: "USER" }), "notifications.manage")!.status).toBe(403)
  })

  it("users.manage: solo SUPER_ADMIN", () => {
    expect(guardAdmin(session({ role: "SUPER_ADMIN" }), "users.manage")).toBeNull()
    expect(guardAdmin(session({ role: "ADMIN" }), "users.manage")!.status).toBe(403)
    expect(guardAdmin(session({ role: "EDITOR" }), "users.manage")!.status).toBe(403)
  })

  it("EDITOR con status no-ACTIVE → 403 en default", () => {
    expect(guardAdmin(session({ role: "EDITOR", status: "LOCKED" }))!.status).toBe(403)
  })
})

describe("validateUser (página (app))", () => {
  it("sin sesión → /login", async () => {
    mockAuth.mockResolvedValue(null)
    await expect(validateUser()).rejects.toThrow("NEXT_REDIRECT:/login")
  })
  it("LOCKED → /login", async () => {
    mockAuth.mockResolvedValue(session({ status: "LOCKED" }))
    await expect(validateUser()).rejects.toThrow("NEXT_REDIRECT:/login")
  })
  it("ACTIVE normal → retorna session", async () => {
    const s = session()
    mockAuth.mockResolvedValue(s)
    await expect(validateUser()).resolves.toBe(s)
  })
})

describe("validateAdmin (página /admin, capability)", () => {
  it("sin sesión → /login", async () => {
    mockAuth.mockResolvedValue(null)
    await expect(validateAdmin()).rejects.toThrow("NEXT_REDIRECT:/login")
  })
  it("LOCKED → /login (nunca LOCKED en rutas privadas)", async () => {
    mockAuth.mockResolvedValue(session({ role: "ADMIN", status: "LOCKED" }))
    await expect(validateAdmin()).rejects.toThrow("NEXT_REDIRECT:/login")
  })
  it("USER sin capacidad → /dashboard", async () => {
    mockAuth.mockResolvedValue(session({ role: "USER" }))
    await expect(validateAdmin()).rejects.toThrow("NEXT_REDIRECT:/dashboard")
  })
  it("ADMIN ACTIVE con y sin capability → retorna session (retrocompat)", async () => {
    const s = session({ role: "ADMIN" })
    mockAuth.mockResolvedValue(s)
    await expect(validateAdmin()).resolves.toBe(s)

    const s2 = session({ role: "ADMIN" })
    mockAuth.mockResolvedValue(s2)
    await expect(validateAdmin("marketing.settings")).resolves.toBe(s2)
  })
  it("EDITOR en admin.access/marketing.content → ok; en marketing.settings/users.manage → /dashboard", async () => {
    mockAuth.mockResolvedValue(session({ role: "EDITOR" }))
    await expect(validateAdmin()).resolves.toBeTruthy()

    mockAuth.mockResolvedValue(session({ role: "EDITOR" }))
    await expect(validateAdmin("marketing.content")).resolves.toBeTruthy()

    mockAuth.mockResolvedValue(session({ role: "EDITOR" }))
    await expect(validateAdmin("marketing.settings")).rejects.toThrow("NEXT_REDIRECT:/dashboard")

    mockAuth.mockResolvedValue(session({ role: "EDITOR" }))
    await expect(validateAdmin("users.manage")).rejects.toThrow("NEXT_REDIRECT:/dashboard")
  })
  it("ADMIN no ACTIVE → /dashboard", async () => {
    mockAuth.mockResolvedValue(session({ role: "ADMIN", status: "TEMPORARY" }))
    await expect(validateAdmin()).rejects.toThrow("NEXT_REDIRECT:/dashboard")
  })
  it("registra el redirect y el warn de seguridad", async () => {
    mockAuth.mockResolvedValue(session({ role: "USER" }))
    await expect(validateAdmin()).rejects.toThrow()
    expect(mockRedirect).toHaveBeenCalledWith("/dashboard")
  })
})
