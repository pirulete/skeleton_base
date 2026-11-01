/**
 * Guard tests de la API admin de Usuarios (capability `users.manage`).
 * 401: sin sesión. 403: USER (sin admin.access), EDITOR y ADMIN (tienen
 * admin.access pero NO users.manage — diferencial de esta feature).
 * Cubre las 4 rutas: GET/POST /api/admin/users, PATCH [id]/role, PATCH [id]/status.
 * @group api
 */
import { test, expect } from "@playwright/test";
import {
  BASE_URL,
  createAuthedContext,
  createUser,
  deleteUserByEmail,
  serverUp,
  uuid,
} from "../marketing/helpers";

const USER_EMAIL = `guard-users-user-${Date.now()}@test.local`;
const EDITOR_EMAIL = `guard-users-editor-${Date.now()}@test.local`;
const ADMIN_EMAIL = `guard-users-admin-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";

type Endpoint = { label: string; method: "GET" | "POST" | "PATCH"; url: () => Promise<string>; data?: object };

const ENDPOINTS: Endpoint[] = [
  { label: "GET /api/admin/users", method: "GET", url: async () => "/api/admin/users" },
  { label: "POST /api/admin/users", method: "POST", url: async () => "/api/admin/users", data: { email: "x@t.local", firstName: "X", lastName: "Y" } },
  { label: "PATCH /api/admin/users/[id]/role", method: "PATCH", url: async () => `/api/admin/users/${await uuid()}/role`, data: { role: "USER" } },
  { label: "PATCH /api/admin/users/[id]/status", method: "PATCH", url: async () => `/api/admin/users/${await uuid()}/status`, data: { status: "LOCKED" } },
];

const HAS_DB = Boolean(process.env.DATABASE_URL);

for (const [role, email] of [
  ["USER", USER_EMAIL],
  ["EDITOR", EDITOR_EMAIL],
  ["ADMIN", ADMIN_EMAIL],
] as const) {
  test.describe(`Guard admin users — 403 con sesión ${role}`, () => {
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

      for (const ep of ENDPOINTS) {
        test(`${ep.label} → 403`, async () => {
          const ctx = await createAuthedContext(email, PASSWORD);
          try {
            const res = await ctx.fetch(await ep.url(), {
              method: ep.method,
              data: ep.data,
            });
            expect(res.status()).toBe(403);
          } finally {
            await ctx.dispose();
          }
        });
      }
    }
  });
}

test.describe("Guard admin users — 401 sin sesión", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("GET /api/admin/users → 401", async ({ request }) => {
    const res = await request.fetch(`${BASE_URL}/api/admin/users`);
    expect(res.status()).toBe(401);
  });

  test("POST /api/admin/users → 401", async ({ request }) => {
    const res = await request.fetch(`${BASE_URL}/api/admin/users`, {
      method: "POST",
      data: { email: "x@t.local", firstName: "X", lastName: "Y" },
    });
    expect(res.status()).toBe(401);
  });

  test("PATCH role → 401", async ({ request }) => {
    const res = await request.fetch(`${BASE_URL}/api/admin/users/${"00000000-0000-0000-0000-000000000000"}/role`, {
      method: "PATCH",
      data: { role: "USER" },
    });
    expect(res.status()).toBe(401);
  });

  test("PATCH status → 401", async ({ request }) => {
    const res = await request.fetch(`${BASE_URL}/api/admin/users/${"00000000-0000-0000-0000-000000000000"}/status`, {
      method: "PATCH",
      data: { status: "LOCKED" },
    });
    expect(res.status()).toBe(401);
  });
});
