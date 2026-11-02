/**
 * Guard tests de la API admin de Evaluaciones (capability `rubrics.manage`).
 * 401 sin sesión · 403 USER (sin admin.access) · 403 EDITOR (admin.access sin
 * rubrics.manage — ND-9) · guard superado en ADMIN (POST → 400 Zod / publish → 404).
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

const USER_EMAIL = `guard-evals-user-${Date.now()}@test.local`;
const EDITOR_EMAIL = `guard-evals-editor-${Date.now()}@test.local`;
const ADMIN_EMAIL = `guard-evals-admin-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";
const ANY_ID = "00000000-0000-0000-0000-000000000000";

const ENDPOINTS: Array<{ method: "GET" | "POST" | "PATCH"; url: string }> = [
  { method: "GET", url: "/api/admin/evaluations" },
  { method: "POST", url: "/api/admin/evaluations" },
  { method: "GET", url: `/api/admin/evaluations/${ANY_ID}` },
  { method: "PATCH", url: `/api/admin/evaluations/${ANY_ID}` },
  { method: "POST", url: `/api/admin/evaluations/${ANY_ID}/publish` },
  { method: "GET", url: `/api/admin/evaluations/series?subjectId=${ANY_ID}&rubricId=${ANY_ID}` },
  { method: "GET", url: `/api/admin/evaluations/coverage?subjectId=${ANY_ID}` },
  { method: "GET", url: `/api/admin/evaluations/${ANY_ID}/pdf` },
];

const HAS_DB = Boolean(process.env.DATABASE_URL);

test.describe("Guard admin evaluations — 401 sin sesión", () => {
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

test.describe("Guard admin evaluations — 403 con sesión USER", () => {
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

test.describe("Guard admin evaluations — 403 con sesión EDITOR (capability rubrics.manage)", () => {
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

/** ADMIN supera el guard: POST → 400 Zod (body vacío) · publish → 404 (id inexistente). */
test.describe("Guard admin evaluations — guard superado con ADMIN", () => {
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

    test("POST /api/admin/evaluations → 400 (Zod, después del guard)", async () => {
      const ctx = await createAuthedContext(ADMIN_EMAIL, PASSWORD);
      try {
        const res = await ctx.post("/api/admin/evaluations", { data: {} });
        expect(res.status()).toBe(400);
      } finally {
        await ctx.dispose();
      }
    });

    test("POST publish inexistente → 404 (después del guard)", async () => {
      const ctx = await createAuthedContext(ADMIN_EMAIL, PASSWORD);
      try {
        const res = await ctx.post(`/api/admin/evaluations/${ANY_ID}/publish`);
        expect(res.status()).toBe(404);
      } finally {
        await ctx.dispose();
      }
    });
  }
});
