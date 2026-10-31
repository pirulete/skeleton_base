/**
 * Guard tests de la API admin de Traducciones (guard dinámico §2.2).
 *  401: sin sesión — el guard corre ANTES del parse (también con query ausente).
 *  403: sesión USER (sin admin.access) en los 4 ops.
 *  403 capability: EDITOR pasa para `page` (marketing.content) pero recibe 403
 *     en `settings` (marketing.settings) — el diferencial del guard dinámico.
 *  400: admin + query/body inválido (locale fuera de TARGET, entityType
 *     desconocido → Zod, field fuera del registry incl. `__proto__`).
 *  404: admin + entidad con entityId malformado (source-resolver la descarta
 *     sin tocar la tabla 0009).
 * Skips ambientales: servidor no disponible; DATABASE_URL para crear sesiones.
 * @group api
 */
import { test, expect } from "@playwright/test";
import {
  BASE_URL,
  createAuthedContext,
  createUser,
  deleteUserByEmail,
  serverUp,
} from "./marketing/helpers";

const USER_EMAIL = `guard-tr-user-${Date.now()}@test.local`;
const EDITOR_EMAIL = `guard-tr-editor-${Date.now()}@test.local`;
const ADMIN_EMAIL = `guard-tr-admin-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";
const NOT_UUID = "not-a-uuid";

const DETAIL_URL = `/api/admin/translations?entityType=page&entityId=${NOT_UUID}`;
const DELETE_URL = `/api/admin/translations?entityType=page&entityId=${NOT_UUID}&field=title&locale=en`;
const ENTITIES_URL = "/api/admin/translations/entities?entityType=page";
const PUT_URL = "/api/admin/translations";

const HAS_DB = Boolean(process.env.DATABASE_URL);

test.describe("Guard admin translations — 401 sin sesión (guard antes de parse)", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("GET detalle sin query → 401 (no 400: el guard va primero)", async ({ request }) => {
    const res = await request.fetch(`${BASE_URL}/api/admin/translations`);
    expect(res.status()).toBe(401);
  });

  test("GET detalle → 401", async ({ request }) => {
    expect((await request.fetch(`${BASE_URL}${DETAIL_URL}`)).status()).toBe(401);
  });

  test("PUT → 401", async ({ request }) => {
    expect((await request.fetch(`${BASE_URL}${PUT_URL}`, { method: "PUT" })).status()).toBe(401);
  });

  test("DELETE → 401", async ({ request }) => {
    expect((await request.fetch(`${BASE_URL}${DELETE_URL}`, { method: "DELETE" })).status()).toBe(401);
  });

  test("GET entities → 401", async ({ request }) => {
    expect((await request.fetch(`${BASE_URL}${ENTITIES_URL}`)).status()).toBe(401);
  });
});

test.describe("Guard admin translations — 403 con sesión USER", () => {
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

    test("los 4 ops → 403", async () => {
      const ctx = await createAuthedContext(USER_EMAIL, PASSWORD);
      try {
        expect((await ctx.get(DETAIL_URL)).status()).toBe(403);
        expect((await ctx.get(ENTITIES_URL)).status()).toBe(403);
        expect(
          (
            await ctx.put(PUT_URL, {
              data: { entityType: "page", entityId: NOT_UUID, locale: "en", rows: [{ field: "title", value: "x" }] },
            })
          ).status(),
        ).toBe(403);
        expect((await ctx.delete(DELETE_URL)).status()).toBe(403);
      } finally {
        await ctx.dispose();
      }
    });
  }
});

/**
 * Diferencial del guard dinámico: EDITOR tiene `marketing.content` (pasa en
 * `page`) pero NO `marketing.settings` → 403 en `settings` (no puede esquivar
 * la restricción de nav/siteName).
 */
test.describe("Guard admin translations — capability dinámica (EDITOR)", () => {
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

    test("EDITOR en settings → 403 (marketing.settings)", async () => {
      const ctx = await createAuthedContext(EDITOR_EMAIL, PASSWORD);
      try {
        expect(
          (await ctx.get(`/api/admin/translations?entityType=settings&entityId=siteName`)).status(),
        ).toBe(403);
        expect(
          (await ctx.get(`/api/admin/translations/entities?entityType=settings`)).status(),
        ).toBe(403);
        expect(
          (
            await ctx.put(PUT_URL, {
              data: { entityType: "settings", entityId: "siteName", locale: "en", rows: [{ field: "$", value: "x" }] },
            })
          ).status(),
        ).toBe(403);
        expect(
          (
            await ctx.delete(
              `/api/admin/translations?entityType=settings&entityId=siteName&field=%24&locale=en`,
            )
          ).status(),
        ).toBe(403);
      } finally {
        await ctx.dispose();
      }
    });

    test("EDITOR en page → pasa el guard (404 por id malformado, no 403)", async () => {
      const ctx = await createAuthedContext(EDITOR_EMAIL, PASSWORD);
      try {
        expect((await ctx.get(DETAIL_URL)).status()).toBe(404);
        expect((await ctx.get(ENTITIES_URL)).status()).toBe(200);
      } finally {
        await ctx.dispose();
      }
    });
  }
});

test.describe("Guard admin translations — 400/404 con sesión ADMIN", () => {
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

    test("400: locale fuera de TARGET y entityType desconocido (Zod tras el guard)", async () => {
      const ctx = await createAuthedContext(ADMIN_EMAIL, PASSWORD);
      try {
        expect(
          (await ctx.get(`/api/admin/translations?entityType=page&entityId=${NOT_UUID}&locale=fr`)).status(),
        ).toBe(400);
        // entityType inválido → capability default (admin pasa) → Zod responde 400
        expect((await ctx.get(`/api/admin/translations?entityType=bogus&entityId=x`)).status()).toBe(400);
        expect((await ctx.get(`/api/admin/translations/entities?entityType=bogus`)).status()).toBe(400);
      } finally {
        await ctx.dispose();
      }
    });

    test("400: PUT schema inválido (locale es, rows vacías)", async () => {
      const ctx = await createAuthedContext(ADMIN_EMAIL, PASSWORD);
      try {
        expect(
          (
            await ctx.put(PUT_URL, {
              data: { entityType: "page", entityId: NOT_UUID, locale: "es", rows: [{ field: "title", value: "x" }] },
            })
          ).status(),
        ).toBe(400);
        expect(
          (
            await ctx.put(PUT_URL, {
              data: { entityType: "page", entityId: NOT_UUID, locale: "en", rows: [] },
            })
          ).status(),
        ).toBe(400);
      } finally {
        await ctx.dispose();
      }
    });

    test("400: field fuera del registry (whitelist anti prototype-pollution)", async () => {
      const ctx = await createAuthedContext(ADMIN_EMAIL, PASSWORD);
      try {
        for (const field of ["evil", "__proto__.x", "constructor"]) {
          const res = await ctx.put(PUT_URL, {
            data: { entityType: "page", entityId: NOT_UUID, locale: "en", rows: [{ field, value: "x" }] },
          });
          expect(res.status(), `field ${field}`).toBe(400);

          const del = await ctx.delete(
            `/api/admin/translations?entityType=page&entityId=${NOT_UUID}&field=${encodeURIComponent(field)}&locale=en`,
          );
          expect(del.status(), `DELETE ${field}`).toBe(400);
        }
      } finally {
        await ctx.dispose();
      }
    });

    test("404: entidad con entityId malformado / key de settings no traducible", async () => {
      const ctx = await createAuthedContext(ADMIN_EMAIL, PASSWORD);
      try {
        expect((await ctx.get(DETAIL_URL)).status()).toBe(404);
        expect(
          (await ctx.get(`/api/admin/translations?entityType=settings&entityId=bogus-key`)).status(),
        ).toBe(404);
      } finally {
        await ctx.dispose();
      }
    });
  }
});
