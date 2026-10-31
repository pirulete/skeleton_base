/**
 * Guard de la ruta /preview/[id] (page route RSC, Fase I).
 * Contrato (technical-design §2.2 / auth-impact §2):
 *   200 admin ACTIVE + admin.access (draft o published) · 404 sin sesión / USER /
 *   id malformado · nunca 401/403 · nunca 3xx (redirect = veto).
 * Fallback documentado: soft-404 (200 + noindex sin contenido) — se acepta como
 * secundario; la aserción de seguridad es "nunca 200 con contenido + <title>Preview:".
 * Skips ambientales documentados: servidor en BASE_URL y DATABASE_URL (SQL real).
 * @group api
 */
import { test, expect } from "@playwright/test";
import {
  BASE_URL,
  cleanupMarketing,
  createAuthedContext,
  createUser,
  deleteUserByEmail,
  getPool,
  serverUp,
} from "./marketing/helpers";

const SUFFIX = Date.now();
const ADMIN_EMAIL = `preview-admin-${SUFFIX}@test.local`;
const USER_EMAIL = `preview-user-${SUFFIX}@test.local`;
const PASSWORD = "TestPass123!";
const SLUG = `preview-guard-${SUFFIX}`;
const PAGE_TITLE = `Página guard ${SUFFIX}`;
const HERO_TITLE = `Hero guard ${SUFFIX}`;
const MALFORMED_ID = "not-a-uuid";

let pageId: string;

test.describe("Preview /preview/[id] — guard 404 sin redirect", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: página + sección + sesiones)");

  test.beforeAll(async () => {
    await createUser({ role: "SUPER_ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
    await createUser({ role: "USER", email: USER_EMAIL, password: PASSWORD });
    const pool = getPool();
    const { rows } = await pool.query(
      `INSERT INTO marketing_pages (slug, title, status) VALUES ($1, $2, 'draft') RETURNING id`,
      [SLUG, PAGE_TITLE]
    );
    pageId = rows[0].id as string;
    await pool.query(
      `INSERT INTO marketing_sections (page_id, block_type, config, sort_order) VALUES ($1, 'hero', $2, 0)`,
      [pageId, JSON.stringify({ title: HERO_TITLE })]
    );
  });

  test.afterAll(async () => {
    await cleanupMarketing(`preview-guard-${SUFFIX}`);
    await deleteUserByEmail(ADMIN_EMAIL);
    await deleteUserByEmail(USER_EMAIL);
  });

  test("admin ACTIVE → 200 con contenido real del draft (hero + <title>Preview:)", async ({ request }) => {
    const ctx = await createAuthedContext(ADMIN_EMAIL, PASSWORD);
    try {
      const res = await ctx.get(`/preview/${pageId}`, { maxRedirects: 0 });
      expect(res.status()).toBe(200);
      const body = await res.text();
      expect(body).toContain(HERO_TITLE);
      expect(body).toContain(`<title>Preview: ${PAGE_TITLE}</title>`);
      expect(body).toContain("noindex"); // robots: noindex + follow: false
    } finally {
      await ctx.dispose();
    }
  });

  test("sin sesión → 404 (o soft-404 sin contenido); jamás 3xx a /login ni contenido draft", async ({ request }) => {
    const res = await request.fetch(`${BASE_URL}/preview/${pageId}`, { maxRedirects: 0 });
    expect(res.status(), `redirect = ${res.headers()["location"] ?? "?"} (contrato: nunca redirect)`).toBe(404);
    const body = await res.text();
    expect(body).not.toContain(HERO_TITLE);
    expect(body).not.toContain(`<title>Preview:`);
  });

  test("USER sin admin.access → 404, nunca contenido draft", async () => {
    const ctx = await createAuthedContext(USER_EMAIL, PASSWORD);
    try {
      const res = await ctx.get(`/preview/${pageId}`, { maxRedirects: 0 });
      expect(res.status()).toBe(404);
      const body = await res.text();
      expect(body).not.toContain(HERO_TITLE);
      expect(body).not.toContain(`<title>Preview:`);
    } finally {
      await ctx.dispose();
    }
  });

  test("id malformado → 404 sin tocar DB", async ({ request }) => {
    const res = await request.fetch(`${BASE_URL}/preview/${MALFORMED_ID}`, { maxRedirects: 0 });
    expect(res.status()).toBe(404);
  });

  test("id válido inexistente → 404 para admin", async () => {
    const ctx = await createAuthedContext(ADMIN_EMAIL, PASSWORD);
    try {
      const res = await ctx.get("/preview/00000000-0000-4000-8000-000000000000", { maxRedirects: 0 });
      expect(res.status()).toBe(404);
    } finally {
      await ctx.dispose();
    }
  });
});
