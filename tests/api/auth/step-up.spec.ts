/**
 * Guard tests del step-up re-auth (Fase N, §1.4).
 * 401 sin sesión · 400 body sin password / password incorrecto ·
 * 403 STEP_UP_REQUIRED en PATCH role/status sin step-up fresco.
 * Skip ambiental: sin DATABASE_URL (no hay cómo crear sesión) o sin servidor.
 * Nota: los 401/400 no consumen el bucket de rate limit (el guard va antes);
 * los que llegan al compare usan IP única (uniqueIp) para aislar el bucket.
 * @group api
 */
import { test, expect } from "@playwright/test";
import { BASE_URL, HAS_DB, serverUp, uniqueIp } from "./helpers";
import {
  createAdminContext,
  createUser,
  deleteUserByEmail,
  uuid,
} from "../admin/marketing/helpers";

const ADMIN_EMAIL = `stepup-guard-admin-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";

test.describe("Step-up — guards", () => {
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL (crear sesión con SQL real)", () => {});
    return;
  }

  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test.beforeAll(async () => {
    await createUser({ role: "SUPER_ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
  });

  test.afterAll(async () => {
    await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
  });

  test("POST verify sin sesión → 401 UNAUTHENTICATED", async ({ request }) => {
    const res = await request.fetch(`${BASE_URL}/api/auth/step-up/verify`, {
      method: "POST",
      data: { password: PASSWORD },
      headers: { "x-forwarded-for": uniqueIp() },
    });
    expect(res.status()).toBe(401);
    expect((await res.json()).code).toBe("UNAUTHENTICATED");
  });

  test("verify sin password en el body → 400", async () => {
    const ctx = await createAdminContext(ADMIN_EMAIL, PASSWORD);
    try {
      const res = await ctx.post("/api/auth/step-up/verify", {
        data: {},
        headers: { "x-forwarded-for": uniqueIp() },
      });
      expect(res.status()).toBe(400);
      expect((await res.json()).error).toBe("Datos inválidos");
    } finally {
      await ctx.dispose();
    }
  });

  test("verify con password incorrecto → 400 genérico (sin filtrar bcrypt ni Set-Cookie)", async () => {
    const ctx = await createAdminContext(ADMIN_EMAIL, PASSWORD);
    try {
      const res = await ctx.post("/api/auth/step-up/verify", {
        data: { password: "WrongPass999!" },
        headers: { "x-forwarded-for": uniqueIp() },
      });
      expect(res.status()).toBe(400);
      expect((await res.json()).error).toBe("Contraseña incorrecta");
      expect(res.headers()["set-cookie"] ?? "").not.toContain("step_up_verified");
    } finally {
      await ctx.dispose();
    }
  });

  test("PATCH role SIN step-up → 403 STEP_UP_REQUIRED (tras guardAdmin, antes del parse)", async () => {
    const ctx = await createAdminContext(ADMIN_EMAIL, PASSWORD);
    try {
      const res = await ctx.patch(`/api/admin/users/${await uuid()}/role`, {
        data: { role: "USER" },
      });
      expect(res.status()).toBe(403);
      expect((await res.json()).code).toBe("STEP_UP_REQUIRED");
    } finally {
      await ctx.dispose();
    }
  });

  test("PATCH status SIN step-up → 403 STEP_UP_REQUIRED", async () => {
    const ctx = await createAdminContext(ADMIN_EMAIL, PASSWORD);
    try {
      const res = await ctx.patch(`/api/admin/users/${await uuid()}/status`, {
        data: { status: "LOCKED" },
      });
      expect(res.status()).toBe(403);
      expect((await res.json()).code).toBe("STEP_UP_REQUIRED");
    } finally {
      await ctx.dispose();
    }
  });
});
