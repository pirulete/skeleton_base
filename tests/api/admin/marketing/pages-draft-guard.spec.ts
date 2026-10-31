/**
 * Guard tests de los endpoints de borradores (Fase J).
 * - 401 sin sesión en POST .../draft/publish y .../draft/discard.
 * - 403 con sesión USER (sin marketing.content).
 * - 404 IDOR: uuid de página inexistente → 404 (nunca 403, sin filtrar existencia).
 * - 404 sección ajena (scope de página sobre el borrador) en PATCH/DELETE.
 * - 400 ids ajenos en reorder sobre página con borrador (validación contra la tabla activa).
 * Skips ambientales: servidor no disponible en BASE_URL, sin DATABASE_URL y
 * migración 0008 sin apply (los flujos con borrador requieren la tabla).
 * @group api
 */
import { test, expect } from "@playwright/test";
import {
  BASE_URL, createAdminContext, createAuthedContext, createUser, deleteUserByEmail,
  draftsTableReady, serverUp, uuid,
} from "./helpers";

const ANY_ID = "00000000-0000-0000-0000-000000000000";
const DRAFT_URLS = [
  `/api/admin/marketing/pages/${ANY_ID}/draft/publish`,
  `/api/admin/marketing/pages/${ANY_ID}/draft/discard`,
];

const HAS_DB = Boolean(process.env.DATABASE_URL);
const USER_EMAIL = `draft-guard-user-${Date.now()}@test.local`;
const ADMIN_EMAIL = `draft-guard-admin-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";

test.describe("Draft publish/discard — guards", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("401 sin sesión en publish y discard", async ({ request }) => {
    for (const url of DRAFT_URLS) {
      const res = await request.fetch(`${BASE_URL}${url}`, { method: "POST" });
      expect(res.status()).toBe(401);
    }
  });

  test("403 con sesión USER (sin marketing.content)", async () => {
    test.skip(!HAS_DB, "Requiere DATABASE_URL para crear sesión USER (SQL real)");
    await createUser({ role: "USER", email: USER_EMAIL, password: PASSWORD });
    const ctx = await createAuthedContext(USER_EMAIL, PASSWORD);
    try {
      for (const url of DRAFT_URLS) {
        const res = await ctx.post(url);
        expect(res.status()).toBe(403);
      }
    } finally {
      await ctx.dispose();
      await deleteUserByEmail(USER_EMAIL);
    }
  });

  test("404 IDOR: uuid de página inexistente en publish y discard (nunca 403)", async () => {
    test.skip(!HAS_DB, "Requiere DATABASE_URL para crear sesión ADMIN (SQL real)");
    await createUser({ role: "ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
    const ctx = await createAdminContext(ADMIN_EMAIL, PASSWORD);
    try {
      for (const url of DRAFT_URLS) {
        const res = await ctx.post(url);
        expect(res.status()).toBe(404);
      }
    } finally {
      await ctx.dispose();
      await deleteUserByEmail(ADMIN_EMAIL);
    }
  });

  test("draft activo: 404 sección ajena en PATCH/DELETE (scope de página) y 400 en reorder", async () => {
    test.skip(!HAS_DB, "Requiere DATABASE_URL (SQL real)");
    test.skip(!(await draftsTableReady()), "Migración 0008 sin apply (tabla marketing_section_drafts ausente) — ejecutar pnpm run db:migrate");

    await createUser({ role: "ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
    const ctx = await createAdminContext(ADMIN_EMAIL, PASSWORD);
    try {
      // Página published + sección → 1ª edición crea el borrador (auto-init)
      const created = await ctx.post("/api/admin/marketing/pages", {
        data: { slug: `draft-guard-${Date.now()}`, title: "Draft guard", status: "draft" },
      });
      expect(created.status()).toBe(201);
      const { page } = await created.json();

      const section = await ctx.post(`/api/admin/marketing/pages/${page.id}/sections`, {
        data: { blockType: "hero", config: { title: "Hola", ctas: [] } },
      });
      expect(section.status()).toBe(201);
      const { section: liveSection } = await section.json();

      await ctx.patch(`/api/admin/marketing/pages/${page.id}`, { data: { status: "published" } });

      const edit = await ctx.patch(
        `/api/admin/marketing/pages/${page.id}/sections/${liveSection.id}`,
        { data: { config: { title: "Hola v2", ctas: [] } } }
      );
      expect(edit.status()).toBe(200);
      expect((await edit.json()).draft).toBe(true); // auto-init + escritura en borrador

      const foreign = await uuid();

      // Sección ajena al borrador de la página → 404 (scope de página, no 403)
      const patch = await ctx.patch(
        `/api/admin/marketing/pages/${page.id}/sections/${foreign}`,
        { data: { config: { title: "x", ctas: [] } } }
      );
      expect(patch.status()).toBe(404);
      const del = await ctx.delete(`/api/admin/marketing/pages/${page.id}/sections/${foreign}`);
      expect(del.status()).toBe(404);

      // Reorder con ids ajenos → 400 (validados contra la tabla activa = draft)
      const reorder = await ctx.put(`/api/admin/marketing/pages/${page.id}/sections`, {
        data: { sectionIds: [foreign] },
      });
      expect(reorder.status()).toBe(400);

      // Limpieza: publicar no aplica (borrador solo con la edit) → discard y borrar
      await ctx.post(`/api/admin/marketing/pages/${page.id}/draft/discard`);
      await ctx.delete(`/api/admin/marketing/pages/${page.id}`);
    } finally {
      await ctx.dispose();
      await deleteUserByEmail(ADMIN_EMAIL);
    }
  });
});
