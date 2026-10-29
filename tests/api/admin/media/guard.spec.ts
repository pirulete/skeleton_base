/**
 * Guard tests de la API admin de Media (capability `media.manage`).
 * 401: sin sesión. 403: sesión USER (sin admin.access).
 * 403 capability: sesión EDITOR (tiene admin.access pero NO media.manage) —
 * prueba el diferencial media.manage vs admin.access.
 * @group api
 */
import { test, expect } from "@playwright/test";
import {
  BASE_URL, createAuthedContext, createUser, deleteUserByEmail,
} from "../marketing/helpers";

const USER_EMAIL = `guard-media-user-${Date.now()}@test.local`;
const EDITOR_EMAIL = `guard-media-editor-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";
const ANY_ID = "00000000-0000-0000-0000-000000000000";

const ENDPOINTS: Array<{ method: "GET" | "POST" | "DELETE"; url: string }> = [
  { method: "GET", url: "/api/admin/media" },
  { method: "POST", url: "/api/admin/media" },
  { method: "DELETE", url: `/api/admin/media/${ANY_ID}` },
];

const HAS_DB = Boolean(process.env.DATABASE_URL);

let serverProbe: Promise<boolean> | null = null;

/** Skip graceful si no hay servidor en BASE_URL (patrón marketing guard). */
function serverUp(): Promise<boolean> {
  if (!serverProbe) {
    serverProbe = fetch(`${BASE_URL}/api/auth/csrf`, { signal: AbortSignal.timeout(2500) })
      .then((res) => res.ok)
      .catch(() => false);
  }
  return serverProbe;
}

test.describe("Guard admin media — 401 sin sesión", () => {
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

test.describe("Guard admin media — 403 con sesión USER", () => {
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
 * `media.manage` → diferencial de esta feature.
 */
test.describe("Guard admin media — 403 con sesión EDITOR (capability media.manage)", () => {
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
      test(`${ep.method} ${ep.url} → 403 (EDITOR sin media.manage)`, async () => {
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
