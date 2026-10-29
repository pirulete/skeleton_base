/**
 * API tests guard-only de settings de notificaciones (admin).
 * 401 sin sesión, 403 con sesión USER, 403 con sesión EDITOR (capability).
 * Happy-path en settings-happy.spec.ts.
 * @group api
 */
import { test, expect } from "@playwright/test";
import {
  BASE_URL,
  createAuthedContext,
  createUser,
  deleteUserByEmail,
} from "../marketing/helpers";

const USER_EMAIL = `notif-admin-user-${Date.now()}@test.local`;
const USER_PASSWORD = "TestPass123!";

let serverProbe: Promise<boolean> | null = null;

function serverUp(): Promise<boolean> {
  if (!serverProbe) {
    serverProbe = fetch(`${BASE_URL}/api/auth/csrf`, { signal: AbortSignal.timeout(2500) })
      .then((res) => res.ok)
      .catch(() => false);
  }
  return serverProbe;
}

test.describe("Admin notifications settings — 401 sin sesión", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("GET → 401", async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/admin/notifications/settings`);
    expect(res.status()).toBe(401);
  });

  test("PUT → 401", async ({ request }) => {
    const res = await request.put(`${BASE_URL}/api/admin/notifications/settings`, {
      data: { pushEnabled: true },
      headers: { "Content-Type": "application/json" },
    });
    expect(res.status()).toBe(401);
  });
});

const HAS_DB = Boolean(process.env.DATABASE_URL);

test.describe("Admin notifications settings — 403 con sesión USER", () => {
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL para crear sesión USER (SQL real)", () => {});
  } else {
    test.beforeEach(async () => {
      test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    });

    test.beforeAll(async () => {
      await createUser({ role: "USER", email: USER_EMAIL, password: USER_PASSWORD });
    });

    test.afterAll(async () => {
      await deleteUserByEmail(USER_EMAIL);
    });

    test("GET y PUT → 403", async () => {
      const ctx = await createAuthedContext(USER_EMAIL, USER_PASSWORD);
      try {
        const get = await ctx.get("/api/admin/notifications/settings");
        expect(get.status()).toBe(403);
        const put = await ctx.put("/api/admin/notifications/settings", {
          data: { inboxEnabled: false },
        });
        expect(put.status()).toBe(403);
      } finally {
        await ctx.dispose();
      }
    });
  }
});

/**
 * 403 capability: EDITOR no posee `notifications.manage`.
 * Requiere enum extendido (migración 0004) + call-sites capability (C3).
 */
const EDITOR_EMAIL = `notif-admin-editor-${Date.now()}@test.local`;
const EDITOR_PASSWORD = "TestPass123!";

test.describe("Admin notifications settings — 403 con sesión EDITOR (capability notifications.manage)", () => {
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL para crear sesión EDITOR (SQL real)", () => {});
  } else {
    test.beforeEach(async () => {
      test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    });

    test.beforeAll(async () => {
      await createUser({ role: "EDITOR", email: EDITOR_EMAIL, password: EDITOR_PASSWORD });
    });

    test.afterAll(async () => {
      await deleteUserByEmail(EDITOR_EMAIL);
    });

    test("GET y PUT → 403", async () => {
      const ctx = await createAuthedContext(EDITOR_EMAIL, EDITOR_PASSWORD);
      try {
        const get = await ctx.get("/api/admin/notifications/settings");
        expect(get.status()).toBe(403);
        const put = await ctx.put("/api/admin/notifications/settings", {
          data: { inboxEnabled: false },
        });
        expect(put.status()).toBe(403);
      } finally {
        await ctx.dispose();
      }
    });
  }
});
