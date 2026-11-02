/**
 * Guard tests de la API admin de Rúbricas (capability `rubrics.manage`).
 * 401: sin sesión. 403: sesión USER (sin admin.access).
 * 403 capability: sesión EDITOR (tiene admin.access pero NO rubrics.manage).
 * 200: sesión ADMIN (GET list) — prueba el diferencial rubrics.manage.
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

const USER_EMAIL = `guard-rubrics-user-${Date.now()}@test.local`;
const EDITOR_EMAIL = `guard-rubrics-editor-${Date.now()}@test.local`;
const ADMIN_EMAIL = `guard-rubrics-admin-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";
const ANY_ID = "00000000-0000-0000-0000-000000000000";

const ENDPOINTS: Array<{ method: "GET" | "POST" | "PATCH"; url: string }> = [
  { method: "GET", url: "/api/admin/rubrics" },
  { method: "POST", url: "/api/admin/rubrics" },
  { method: "GET", url: `/api/admin/rubrics/${ANY_ID}` },
  { method: "PATCH", url: `/api/admin/rubrics/${ANY_ID}` },
];

const HAS_DB = Boolean(process.env.DATABASE_URL);

test.describe("Guard admin rubrics — 401 sin sesión", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  for (const ep of ENDPOINTS) {
    test(`${ep.method} ${ep.url} → 401`, async ({ request }) => {
      const res = await request.fetch(`${BASE_URL}${ep.url}`, { method: ep.method });
      expect(res.status()).toBe(401);
    });
  }
});

test.describe("Guard admin rubrics — 403 con sesión USER", () => {
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL para crear sesión USER (SQL real)", () => {});
  } else {
    test.beforeEach(async () => {
      test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    });

    test.beforeAll(async () => {
      await createUser({ role: "USER", email: USER_EMAIL, password: PASSWORD });
    });

    test.afterAll(async () => {
      await deleteUserByEmail(USER_EMAIL);
    });

    for (const ep of ENDPOINTS) {
      test(`${ep.method} ${ep.url} → 403`, async () => {
        const ctx = await createAuthedContext(USER_EMAIL, PASSWORD);
        try {
          const res = await ctx.fetch(ep.url, { method: ep.method });
          expect(res.status()).toBe(403);
        } finally {
          await ctx.dispose();
        }
      });
    }
  }
});

/**
 * 403 capability: EDITOR tiene `admin.access` (ve el back-office) pero NO
 * `rubrics.manage` (ND-9) → diferencial de esta feature.
 */
test.describe("Guard admin rubrics — 403 con sesión EDITOR (capability rubrics.manage)", () => {
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL para crear sesión EDITOR (SQL real)", () => {});
  } else {
    test.beforeEach(async () => {
      test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    });

    test.beforeAll(async () => {
      await createUser({ role: "EDITOR", email: EDITOR_EMAIL, password: PASSWORD });
    });

    test.afterAll(async () => {
      await deleteUserByEmail(EDITOR_EMAIL);
    });

    for (const ep of ENDPOINTS) {
      test(`${ep.method} ${ep.url} → 403 (EDITOR sin rubrics.manage)`, async () => {
        const ctx = await createAuthedContext(EDITOR_EMAIL, PASSWORD);
        try {
          const res = await ctx.fetch(ep.url, { method: ep.method });
          expect(res.status()).toBe(403);
        } finally {
          await ctx.dispose();
        }
      });
    }
  }
});

/** 200 con ADMIN: el guard deja pasar la capability rubrics.manage. */
test.describe("Guard admin rubrics — 200 con sesión ADMIN", () => {
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL para crear sesión ADMIN (SQL real)", () => {});
  } else {
    test.beforeEach(async () => {
      test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    });

    test.beforeAll(async () => {
      await createUser({ role: "ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
    });

    test.afterAll(async () => {
      await deleteUserByEmail(ADMIN_EMAIL);
    });

    test("GET /api/admin/rubrics → 200 para ADMIN", async () => {
      const ctx = await createAuthedContext(ADMIN_EMAIL, PASSWORD);
      try {
        const res = await ctx.get("/api/admin/rubrics");
        expect(res.status()).toBe(200);
        const body = await res.json();
        expect(Array.isArray(body.rubrics)).toBe(true);
        expect(typeof body.total).toBe("number");
      } finally {
        await ctx.dispose();
      }
    });
  }
});
