/**
 * Guard tests de la API de Auditoría (capability `audit.view`).
 * 401 sin sesión; 403 con USER/EDITOR/ADMIN (tienen admin.access pero NO
 * audit.view — diferencial: solo SUPER_ADMIN).
 * @group api
 */
import { test, expect } from "@playwright/test";
import {
  BASE_URL,
  createAuthedContext,
  createUser,
  deleteUserByEmail,
  serverUp,
} from "../marketing/helpers";

const USER_EMAIL = `guard-audit-user-${Date.now()}@test.local`;
const EDITOR_EMAIL = `guard-audit-editor-${Date.now()}@test.local`;
const ADMIN_EMAIL = `guard-audit-admin-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";

const HAS_DB = Boolean(process.env.DATABASE_URL);

for (const [role, email] of [
  ["USER", USER_EMAIL],
  ["EDITOR", EDITOR_EMAIL],
  ["ADMIN", ADMIN_EMAIL],
] as const) {
  test.describe(`Guard admin audit — 403 con sesión ${role}`, () => {
    if (!HAS_DB) {
      test.skip(`Requiere DATABASE_URL para crear sesión ${role} (SQL real)`, () => {});
    } else {
      test.beforeEach(async () => {
        test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
      });

      test.beforeAll(async () => {
        await createUser({ role, email, password: PASSWORD });
      });

      test.afterAll(async () => {
        await deleteUserByEmail(email);
      });

      test("GET /api/admin/audit → 403", async () => {
        const ctx = await createAuthedContext(email, PASSWORD);
        try {
          const res = await ctx.get("/api/admin/audit");
          expect(res.status()).toBe(403);
        } finally {
          await ctx.dispose();
        }
      });
    }
  });
}

test.describe("Guard admin audit — 401 sin sesión + cero mutaciones", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  for (const method of ["POST", "PATCH", "DELETE", "PUT"] as const) {
    test(`${method} /api/admin/audit → 405/404 (sin handler, cero mutaciones)`, async ({
      request,
    }) => {
      const res = await request.fetch(`${BASE_URL}/api/admin/audit`, { method });
      expect([404, 405]).toContain(res.status());
    });
  }

  test("GET sin sesión → 401", async ({ request }) => {
    const res = await request.fetch(`${BASE_URL}/api/admin/audit`);
    expect(res.status()).toBe(401);
  });
});
