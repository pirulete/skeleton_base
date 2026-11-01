/**
 * Guard tests de admin terms (Fase N, §1.1 — capability `marketing.settings`).
 * 401 sin sesión · 403 EDITOR (tiene admin.access pero NO marketing.settings) ·
 * 400 Zod (create/query) · 404 PATCH inexistente.
 * Skip ambiental: sin DATABASE_URL o sin servidor.
 * @group api
 */
import { test, expect } from "@playwright/test";
import { BASE_URL, HAS_DB, serverUp } from "../auth/helpers";
import {
  createAdminContext,
  createUser,
  deleteUserByEmail,
  uuid,
} from "../admin/marketing/helpers";

const ADMIN_EMAIL = `terms-guard-admin-${Date.now()}@test.local`;
const EDITOR_EMAIL = `terms-guard-editor-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";

test.describe("Admin terms — guards", () => {
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL (crear sesiones con SQL real)", () => {});
    return;
  }

  test.beforeAll(async () => {
    await createUser({ role: "SUPER_ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
    await createUser({ role: "EDITOR", email: EDITOR_EMAIL, password: PASSWORD });
  });

  test.afterAll(async () => {
    await deleteUserByEmail(EDITOR_EMAIL).catch(() => undefined);
    await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
  });

  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("GET sin sesión → 401", async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/admin/terms`);
    expect(res.status()).toBe(401);
  });

  test("POST sin sesión → 401", async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/admin/terms`, {
      data: { title: "T", content: "c" },
    });
    expect(res.status()).toBe(401);
  });

  test("EDITOR → 403 (sin marketing.settings) en las 5 ops", async () => {
    const ctx = await createAdminContext(EDITOR_EMAIL, PASSWORD);
    try {
      const id = await uuid();
      const list = await ctx.get("/api/admin/terms");
      expect(list.status()).toBe(403);

      const create = await ctx.post("/api/admin/terms", {
        data: { title: "T", content: "c" },
      });
      expect(create.status()).toBe(403);

      const patch = await ctx.patch(`/api/admin/terms/${id}`, {
        data: { title: "T2" },
      });
      expect(patch.status()).toBe(403);

      const publish = await ctx.post(`/api/admin/terms/${id}/publish`);
      expect(publish.status()).toBe(403);

      const acceptances = await ctx.get(`/api/admin/terms/${id}/acceptances`);
      expect(acceptances.status()).toBe(403);
    } finally {
      await ctx.dispose();
    }
  });

  test("POST body inválido → 400 Zod (como ADMIN)", async () => {
    const ctx = await createAdminContext(ADMIN_EMAIL, PASSWORD);
    try {
      const res = await ctx.post("/api/admin/terms", {
        data: { title: "", content: "" },
      });
      expect(res.status()).toBe(400);
      expect((await res.json()).error).toBe("Datos inválidos");
    } finally {
      await ctx.dispose();
    }
  });

  test("PATCH id inexistente → 404 (como ADMIN)", async () => {
    const ctx = await createAdminContext(ADMIN_EMAIL, PASSWORD);
    try {
      const res = await ctx.patch(`/api/admin/terms/${await uuid()}`, {
        data: { title: "Nuevo título" },
      });
      expect(res.status()).toBe(404);
    } finally {
      await ctx.dispose();
    }
  });

  test("GET acceptances query inválida → 400", async () => {
    const ctx = await createAdminContext(ADMIN_EMAIL, PASSWORD);
    try {
      const res = await ctx.get(`/api/admin/terms/${await uuid()}/acceptances?limit=0`);
      expect(res.status()).toBe(400);
    } finally {
      await ctx.dispose();
    }
  });
});
