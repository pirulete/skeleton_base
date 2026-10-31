/**
 * Happy-path del admin de traducciones (SQL real contra DB).
 * Cubre: GET entities 200 + detalle 200 (source ES + translations), PUT 200
 * con fila real en content_translations + idempotencia (1 sola fila), 400
 * (field fuera del registry, entidad inexistente), GET 404 y DELETE 200 →
 * fila borrada → 404 al repetir.
 * Skips ambientales documentados (convención Fase B/C):
 *  - sin DATABASE_URL → todo el archivo (SQL real);
 *  - servidor no disponible en BASE_URL;
 *  - migración 0009 sin apply (tabla content_translations ausente).
 * @group api
 */
import { test, expect } from "@playwright/test";
import {
  BASE_URL,
  createAdminContext,
  createUser,
  deleteUserByEmail,
  getPool,
  serverUp,
} from "./marketing/helpers";

const ADMIN_EMAIL = `admin-tr-happy-${Date.now()}@test.local`;
const ADMIN_PASSWORD = "TestPass123!";
const SUFFIX = Date.now();
const SLUG = `happy-tr-${SUFFIX}`;
const PAGE_TITLE = `Happy Translations ${SUFFIX}`;
const EN_TITLE = `EN title ${SUFFIX}`;
const NOT_UUID = "00000000-0000-0000-0000-000000000000";

test.describe("Admin translations — happy-path", () => {
  const HAS_DB = Boolean(process.env.DATABASE_URL);
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL (SQL real contra DB)", () => {});
    return;
  }

  let tableReady = false;
  let pageId: string | null = null;
  let ctx: Awaited<ReturnType<typeof createAdminContext>> | null = null;

  test.beforeAll(async () => {
    // Verificación post-migración (regla AGENTS.md): el migrador puede
    // reportar éxito sin ejecutar el SQL → skip explícito si falta.
    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'content_translations' AND column_name = 'value'`,
    );
    tableReady = rows.length > 0;
    if (!tableReady) return;

    await createUser({ role: "ADMIN", email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    ctx = await createAdminContext(ADMIN_EMAIL, ADMIN_PASSWORD);
    const page = await pool.query(
      `INSERT INTO marketing_pages (slug, title, status) VALUES ($1, $2, 'published') RETURNING id`,
      [SLUG, PAGE_TITLE],
    );
    pageId = page.rows[0].id as string;
  });

  test.afterAll(async () => {
    await ctx?.dispose();
    if (tableReady && pageId) {
      const pool = getPool();
      await pool.query(`DELETE FROM content_translations WHERE entity_id = $1`, [pageId]);
      await pool.query(`DELETE FROM marketing_pages WHERE slug = $1`, [SLUG]).catch(() => undefined);
    }
    await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
  });

  test("GET entities 200 + detalle 200 (source ES) + 400/404", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0009 sin apply (tabla content_translations ausente) — ejecutar pnpm run db:migrate");

    const entities = await ctx!.get("/api/admin/translations/entities?entityType=page");
    expect(entities.status()).toBe(200);
    const list = (await entities.json()).entities as Array<{ id: string; label: string }>;
    expect(list.some((e) => e.id === pageId)).toBe(true);

    // settings: lista de keys (puede venir vacía si no hay filas sembradas)
    const settings = await ctx!.get("/api/admin/translations/entities?entityType=settings");
    expect(settings.status()).toBe(200);
    expect(Array.isArray((await settings.json()).entities)).toBe(true);

    const detail = await ctx!.get(`/api/admin/translations?entityType=page&entityId=${pageId}`);
    expect(detail.status()).toBe(200);
    expect(detail.headers()["cache-control"]).toContain("no-store");
    const body = await detail.json();
    expect(body.source.find((s: { field: string }) => s.field === "title")?.value).toBe(PAGE_TITLE);
    expect(body.translations).toEqual([]);

    // 400: locale fuera de TARGET · 404: entidad inexistente
    expect(
      (await ctx!.get(`/api/admin/translations?entityType=page&entityId=${pageId}&locale=fr`)).status(),
    ).toBe(400);
    expect(
      (await ctx!.get(`/api/admin/translations?entityType=page&entityId=${NOT_UUID}`)).status(),
    ).toBe(404);
  });

  test("PUT 200 + fila en DB + idempotencia → GET refleja → DELETE 200 → 404", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0009 sin apply (tabla content_translations ausente) — ejecutar pnpm run db:migrate");

    const put = await ctx!.put("/api/admin/translations", {
      data: { entityType: "page", entityId: pageId, locale: "en", rows: [{ field: "title", value: EN_TITLE }] },
    });
    expect(put.status()).toBe(200);
    expect(await put.json()).toEqual({ ok: true, saved: 1 });

    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT locale, value FROM content_translations
       WHERE entity_type = 'page' AND entity_id = $1 AND field = 'title'`,
      [pageId],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].locale).toBe("en");
    expect(rows[0].value).toBe(EN_TITLE);

    // Idempotencia: re-PUT no duplica (ON CONFLICT excluded.value)
    const again = await ctx!.put("/api/admin/translations", {
      data: { entityType: "page", entityId: pageId, locale: "en", rows: [{ field: "title", value: `${EN_TITLE} v2` }] },
    });
    expect(again.status()).toBe(200);
    const { rows: afterPut } = await pool.query(
      `SELECT value FROM content_translations
       WHERE entity_type = 'page' AND entity_id = $1 AND field = 'title'`,
      [pageId],
    );
    expect(afterPut).toHaveLength(1);
    expect(afterPut[0].value).toBe(`${EN_TITLE} v2`);

    const detail = await ctx!.get(`/api/admin/translations?entityType=page&entityId=${pageId}`);
    const body = await detail.json();
    expect(body.translations.find((t: { field: string }) => t.field === "title")?.value).toBe(
      `${EN_TITLE} v2`,
    );

    // 400: field fuera del registry + entidad inexistente (sin filas fantasma)
    expect(
      (
        await ctx!.put("/api/admin/translations", {
          data: { entityType: "page", entityId: pageId, locale: "en", rows: [{ field: "evil", value: "x" }] },
        })
      ).status(),
    ).toBe(400);
    expect(
      (
        await ctx!.put("/api/admin/translations", {
          data: { entityType: "page", entityId: NOT_UUID, locale: "en", rows: [{ field: "title", value: "x" }] },
        })
      ).status(),
    ).toBe(400);
    const { rows: ghosts } = await pool.query(
      `SELECT id FROM content_translations WHERE entity_id = $1`,
      [NOT_UUID],
    );
    expect(ghosts).toHaveLength(0);

    // DELETE 200 → fila borrada → 404 al repetir
    const del = await ctx!.delete(
      `/api/admin/translations?entityType=page&entityId=${pageId}&field=title&locale=en`,
    );
    expect(del.status()).toBe(200);
    expect(await del.json()).toEqual({ ok: true });
    const { rows: gone } = await pool.query(
      `SELECT id FROM content_translations WHERE entity_type = 'page' AND entity_id = $1 AND field = 'title'`,
      [pageId],
    );
    expect(gone).toHaveLength(0);

    const delAgain = await ctx!.delete(
      `/api/admin/translations?entityType=page&entityId=${pageId}&field=title&locale=en`,
    );
    expect(delAgain.status()).toBe(404);
  });
});
