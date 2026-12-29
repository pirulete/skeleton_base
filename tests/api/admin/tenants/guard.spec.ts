/**
 * Guard tests de la API admin de Tenants (capability `platform.tenants.manage`).
 * 401: sin sesión. 403: sesión USER (sin admin.access).
 * 403 capability: sesión ADMIN (tiene admin.access pero NO
 * platform.tenants.manage — solo SUPER_ADMIN). 400: body/query inválido con
 * SUPER_ADMIN (el guard corre antes que el parse). Además: 401 del endpoint
 * de selección POST/DELETE /api/user/tenant/resolve.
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

const USER_EMAIL = `guard-tenants-user-${Date.now()}@test.local`;
const ADMIN_EMAIL = `guard-tenants-admin-${Date.now()}@test.local`;
const SUPER_EMAIL = `guard-tenants-super-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";
const ANY_ID = "00000000-0000-0000-0000-000000000000";

const ENDPOINTS: Array<{ method: "GET" | "POST" | "PATCH"; url: string }> = [
  { method: "GET", url: "/api/admin/tenants" },
  { method: "POST", url: "/api/admin/tenants" },
  { method: "PATCH", url: `/api/admin/tenants/${ANY_ID}` },
];

const RESOLVE_ENDPOINTS: Array<{ method: "POST" | "DELETE"; url: string }> = [
  { method: "POST", url: "/api/user/tenant/resolve" },
  { method: "DELETE", url: "/api/user/tenant/resolve" },
];

const HAS_DB = Boolean(process.env.DATABASE_URL);

test.describe("Guard admin tenants — 401 sin sesión", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  for (const ep of ENDPOINTS) {
    test(`${ep.method} ${ep.url} → 401`, async ({ request }) => {
      const res = await request.fetch(`${BASE_URL}${ep.url}`, {
        method: ep.method,
        data: ep.method === "GET" ? undefined : {},
      });
      expect(res.status()).toBe(401);
    });
  }
});

test.describe("Guard user tenant resolve — 401 sin sesión", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  for (const ep of RESOLVE_ENDPOINTS) {
    test(`${ep.method} ${ep.url} → 401`, async ({ request }) => {
      const res = await request.fetch(`${BASE_URL}${ep.url}`, {
        method: ep.method,
        data: ep.method === "POST" ? { slug: "acme" } : undefined,
      });
      expect(res.status()).toBe(401);
    });
  }
});

test.describe("Guard admin tenants — 403 con sesión USER", () => {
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
          const res = await ctx.fetch(ep.url, {
            method: ep.method,
            data: ep.method === "GET" ? undefined : {},
          });
          expect(res.status()).toBe(403);
        } finally {
          await ctx.dispose();
        }
      });
    }
  }
});

/**
 * 403 capability: ADMIN tiene `admin.access` (ve el back-office) pero NO
 * `platform.tenants.manage` (solo SUPER_ADMIN) → diferencial de esta feature.
 */
test.describe("Guard admin tenants — 403 con sesión ADMIN (capability platform.tenants.manage)", () => {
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

    for (const ep of ENDPOINTS) {
      test(`${ep.method} ${ep.url} → 403 (ADMIN sin platform.tenants.manage)`, async () => {
        const ctx = await createAuthedContext(ADMIN_EMAIL, PASSWORD);
        try {
          const res = await ctx.fetch(ep.url, {
            method: ep.method,
            data: ep.method === "GET" ? undefined : {},
          });
          expect(res.status()).toBe(403);
        } finally {
          await ctx.dispose();
        }
      });
    }
  }
});

/** 400 con SUPER_ADMIN: el guard pasa y el parse Zod rechaza (sin tocar la DB). */
test.describe("Guard admin tenants — 400 con body/query inválido (SUPER_ADMIN)", () => {
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL para crear sesión SUPER_ADMIN (SQL real)", () => {});
  } else {
    test.beforeEach(async () => {
      test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    });

    test.beforeAll(async () => {
      await createUser({ role: "SUPER_ADMIN", email: SUPER_EMAIL, password: PASSWORD });
    });

    test.afterAll(async () => {
      await deleteUserByEmail(SUPER_EMAIL);
    });

    test("POST slug inválido → 400 Zod", async () => {
      const ctx = await createAuthedContext(SUPER_EMAIL, PASSWORD);
      try {
        const res = await ctx.post("/api/admin/tenants", {
          data: { slug: "Slug con espacios" },
        });
        expect(res.status()).toBe(400);
        expect(await res.json()).toHaveProperty("error");
      } finally {
        await ctx.dispose();
      }
    });

    test("POST slug reservado app_template → 400", async () => {
      const ctx = await createAuthedContext(SUPER_EMAIL, PASSWORD);
      try {
        const res = await ctx.post("/api/admin/tenants", {
          data: { slug: "app_template" },
        });
        expect(res.status()).toBe(400);
      } finally {
        await ctx.dispose();
      }
    });

    test("PATCH body vacío → 400 (al menos un campo)", async () => {
      const ctx = await createAuthedContext(SUPER_EMAIL, PASSWORD);
      try {
        const res = await ctx.patch(`/api/admin/tenants/${ANY_ID}`, { data: {} });
        expect(res.status()).toBe(400);
      } finally {
        await ctx.dispose();
      }
    });

    test("GET query inválida → 400", async () => {
      const ctx = await createAuthedContext(SUPER_EMAIL, PASSWORD);
      try {
        const res = await ctx.get("/api/admin/tenants?limit=999");
        expect(res.status()).toBe(400);
      } finally {
        await ctx.dispose();
      }
    });
  }
});
