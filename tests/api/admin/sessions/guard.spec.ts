/**
 * Guard tests de la API admin de Sesiones (capability `users.manage`).
 * 401: sin sesión. 403: USER/EDITOR (sin users.manage) y LOCKED (sesión
 * creada antes del lock — D9). 400: uuid malformado en params (Zod, con
 * sesión SUPER_ADMIN para pasar el guard).
 * Cubre las 5 ops: GET /api/admin/sessions, POST [id]/revoke,
 * POST user/[userId]/revoke, GET/PUT /api/admin/session-settings.
 * @group api
 */
import { test, expect } from "@playwright/test";
import {
  BASE_URL,
  createAdminContext,
  createAuthedContext,
  createUser,
  deleteUserByEmail,
  getPool,
  serverUp,
  uuid,
} from "../marketing/helpers";

const USER_EMAIL = `guard-sessions-user-${Date.now()}@test.local`;
const EDITOR_EMAIL = `guard-sessions-editor-${Date.now()}@test.local`;
const ADMIN_EMAIL = `guard-sessions-admin-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";

const HAS_DB = Boolean(process.env.DATABASE_URL);

type Endpoint = {
  label: string;
  method: "GET" | "POST" | "PUT";
  url: () => Promise<string>;
  data?: object;
};

const ENDPOINTS: Endpoint[] = [
  { label: "GET /api/admin/sessions", method: "GET", url: async () => "/api/admin/sessions" },
  {
    label: "POST /api/admin/sessions/[id]/revoke",
    method: "POST",
    url: async () => `/api/admin/sessions/${await uuid()}/revoke`,
  },
  {
    label: "POST /api/admin/sessions/user/[userId]/revoke",
    method: "POST",
    url: async () => `/api/admin/sessions/user/${await uuid()}/revoke`,
  },
  { label: "GET /api/admin/session-settings", method: "GET", url: async () => "/api/admin/session-settings" },
  {
    label: "PUT /api/admin/session-settings",
    method: "PUT",
    url: async () => "/api/admin/session-settings",
    data: { accessTokenTtl: 30 },
  },
];

for (const [role, email] of [
  ["USER", USER_EMAIL],
  ["EDITOR", EDITOR_EMAIL],
] as const) {
  test.describe(`Guard admin sessions — 403 con sesión ${role}`, () => {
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

test.describe("Guard admin sessions — 403 LOCKED (D9) y 400 uuid", () => {
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL (SQL real)", () => {});
    return;
  }

  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("GET /api/admin/sessions → 403 con sesión LOCKED", async () => {
    // Sesión viva creada con usuario ACTIVE; luego se lockea vía SQL →
    // el jwt refresh lee status de DB → guardAdmin → 403.
    await createUser({ role: "SUPER_ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
    const ctx = await createAuthedContext(ADMIN_EMAIL, PASSWORD);
    try {
      await getPool().query(`UPDATE users SET status = 'LOCKED' WHERE email = $1`, [ADMIN_EMAIL]);
      const res = await ctx.get("/api/admin/sessions");
      expect(res.status()).toBe(403);
    } finally {
      await ctx.dispose();
      await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
    }
  });

  test("POST [id]/revoke → 400 uuid malformado (Zod param, post-guard)", async () => {
    await createUser({ role: "SUPER_ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
    const ctx = await createAdminContext(ADMIN_EMAIL, PASSWORD);
    try {
      const res = await ctx.post("/api/admin/sessions/not-a-uuid/revoke");
      expect(res.status()).toBe(400);
      expect((await res.json()).error).toBe("Datos inválidos");
    } finally {
      await ctx.dispose();
      await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
    }
  });

  test("401 sin sesión en las 5 ops", async ({ request }) => {
    const zero = "00000000-0000-0000-0000-000000000000";
    const checks: Array<{ method: "GET" | "POST" | "PUT"; url: string; data?: object }> = [
      { method: "GET", url: "/api/admin/sessions" },
      { method: "POST", url: `/api/admin/sessions/${zero}/revoke` },
      { method: "POST", url: `/api/admin/sessions/user/${zero}/revoke` },
      { method: "GET", url: "/api/admin/session-settings" },
      { method: "PUT", url: "/api/admin/session-settings", data: { accessTokenTtl: 30 } },
    ];
    for (const c of checks) {
      const res = await request.fetch(`${BASE_URL}${c.url}`, { method: c.method, data: c.data });
      expect(res.status(), `${c.method} ${c.url}`).toBe(401);
    }
  });
});
