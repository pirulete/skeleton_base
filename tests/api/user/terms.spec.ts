/**
 * Guard tests de user terms (Fase N, §1.2): 401 sin sesión · 400 Zod ·
 * 400 VERSION_NOT_CURRENT (D8: el check vive en la route — con o sin versión
 * vigente, un id distinto al current ⇒ 400) · 403 TEMPORARY (solo ACTIVE
 * acepta). Sin crear versión vigente aquí: cero estado compartido con los
 * happy-paths que sí publican (evita la carrera por el único `is_current`).
 * Skip ambiental: sin DATABASE_URL o sin servidor.
 * @group api
 */
import { test, expect } from "@playwright/test";
import { BASE_URL, HAS_DB, insertUser, serverUp, cleanupTestUser } from "../auth/helpers";
import {
  createAuthedContext,
  uuid,
} from "../admin/marketing/helpers";

const USER_EMAIL = `terms-guard-user-${Date.now()}@test.local`;
const TEMP_EMAIL = `terms-guard-temp-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";

test.describe("User terms — guards", () => {
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL (crear sesiones con SQL real)", () => {});
    return;
  }

  test.beforeAll(async () => {
    await insertUser({ email: USER_EMAIL, password: PASSWORD, status: "ACTIVE" });
    await insertUser({ email: TEMP_EMAIL, password: PASSWORD, status: "TEMPORARY" });
  });

  test.afterAll(async () => {
    await cleanupTestUser(TEMP_EMAIL).catch(() => undefined);
    await cleanupTestUser(USER_EMAIL).catch(() => undefined);
  });

  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("accept sin sesión → 401", async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/user/terms/accept`, {
      data: { termsVersionId: await uuid() },
    });
    expect(res.status()).toBe(401);
  });

  test("status sin sesión → 401", async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/user/terms/status`);
    expect(res.status()).toBe(401);
  });

  test("accept uuid malformado → 400 Zod", async () => {
    const ctx = await createAuthedContext(USER_EMAIL, PASSWORD);
    try {
      const res = await ctx.post("/api/user/terms/accept", {
        data: { termsVersionId: "no-es-uuid" },
      });
      expect(res.status()).toBe(400);
    } finally {
      await ctx.dispose();
    }
  });

  test("accept versión NO vigente → 400 VERSION_NOT_CURRENT (D8)", async () => {
    const ctx = await createAuthedContext(USER_EMAIL, PASSWORD);
    try {
      const res = await ctx.post("/api/user/terms/accept", {
        data: { termsVersionId: await uuid() },
      });
      expect(res.status()).toBe(400);
      expect((await res.json()).code).toBe("VERSION_NOT_CURRENT");
    } finally {
      await ctx.dispose();
    }
  });

  test("accept como TEMPORARY → 403 (solo ACTIVE acepta)", async () => {
    const ctx = await createAuthedContext(TEMP_EMAIL, PASSWORD);
    try {
      const res = await ctx.post("/api/user/terms/accept", {
        data: { termsVersionId: await uuid() },
      });
      expect(res.status()).toBe(403);
    } finally {
      await ctx.dispose();
    }
  });

  test("status como TEMPORARY → requiresAcceptance:false (claim semantics)", async () => {
    const ctx = await createAuthedContext(TEMP_EMAIL, PASSWORD);
    try {
      const res = await ctx.get("/api/user/terms/status");
      expect(res.status()).toBe(200);
      const body = await res.json();
      expect(body.requiresAcceptance).toBe(false);
      expect(body.currentVersion).toBeNull();
    } finally {
      await ctx.dispose();
    }
  });
});
