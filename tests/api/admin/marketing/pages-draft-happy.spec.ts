/**
 * Happy-path de borradores (Fase J) con SQL real contra NeonDB.
 * Flujo: página published + 2 secciones → editar → marketing_sections INTACTO +
 * drafts llenos + draft_started_at seteado → publish → live reflejado con los
 * MISMOS uuids + draft limpio → audits draft_auto_created/draft_published con
 * userId correcto → publish idempotente SIN audit nuevo (promoted:false) →
 * discard sin efecto público → despublicar con borrador limpia el draft en la
 * MISMA tx (audit discard_on_unpublish).
 * Skips ambientales: sin DATABASE_URL / migración 0008 sin apply (tabla ausente).
 * @group api
 */
import { test, expect } from "@playwright/test";
import {
  BASE_URL,
  cleanupMarketing,
  createAdminContext,
  createUser,
  deleteUserByEmail,
  draftsTableReady,
  getPool,
  serverUp,
} from "./helpers";

// RUN_ID con aleatorio: repeats/workers paralelos pueden cargar el módulo en el mismo ms → colisión de slug/email (409 / delete cruzado).
const RUN_ID = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const ADMIN_EMAIL = `admin-drafts-${RUN_ID}@test.local`;
const ADMIN_PASSWORD = "TestPass123!";
const PREFIX = `drafts-happy-${RUN_ID}-`;

const HAS_DB = Boolean(process.env.DATABASE_URL);

test.describe("Admin marketing drafts — happy-path", () => {
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL (SQL real contra NeonDB)", () => {});
    return;
  }

  let tableReady = false;
  let ctx: Awaited<ReturnType<typeof createAdminContext>> | null = null;
  let adminId = "";

  test.beforeAll(async () => {
    // Verificación de tabla post-migración (regla AGENTS.md): el migrador puede
    // reportar éxito sin ejecutar el SQL → skip explícito si falta.
    tableReady = await draftsTableReady();
    if (!tableReady) return;

    await createUser({ role: "ADMIN", email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    ctx = await createAdminContext(ADMIN_EMAIL, ADMIN_PASSWORD);
    const { rows } = await getPool().query(`SELECT id FROM users WHERE email = $1`, [ADMIN_EMAIL]);
    adminId = rows[0]?.id ?? "";
  });

  test.afterAll(async () => {
    await ctx?.dispose();
    if (tableReady) await cleanupMarketing(PREFIX).catch(() => undefined);
    if (HAS_DB) await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
  });

  test("editar → publish → uuids preservados → idempotente → discard → despublicar limpia draft", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0008 sin apply (tabla marketing_section_drafts ausente) — ejecutar pnpm run db:migrate");

    const pool = getPool();

    // ── Setup: página published con 2 secciones (vía API) ──────────────
    const created = await ctx!.post("/api/admin/marketing/pages", {
      data: { slug: `${PREFIX}home`, title: "Drafts home", status: "draft" },
    });
    expect(created.status()).toBe(201);
    const { page } = await created.json();

    const hero = await ctx!.post(`/api/admin/marketing/pages/${page.id}/sections`, {
      data: { blockType: "hero", config: { title: "Hero v1", ctas: [] } },
    });
    expect(hero.status()).toBe(201);
    const { section: heroSection } = await hero.json();

    const cta = await ctx!.post(`/api/admin/marketing/pages/${page.id}/sections`, {
      data: { blockType: "cta_banner", config: { title: "CTA v1" } },
    });
    expect(cta.status()).toBe(201);

    const publish0 = await ctx!.patch(`/api/admin/marketing/pages/${page.id}`, {
      data: { status: "published" },
    });
    expect(publish0.status()).toBe(200);

    const liveBefore = await pool.query(
      `SELECT id, config FROM marketing_sections WHERE page_id = $1 ORDER BY sort_order, created_at, id`,
      [page.id]
    );
    expect(liveBefore.rows).toHaveLength(2);
    const liveIdsBefore = liveBefore.rows.map((r) => r.id);

    // ── 1ª edición sobre published → auto-init + escritura en draft ────
    const edit = await ctx!.patch(`/api/admin/marketing/pages/${page.id}/sections/${heroSection.id}`, {
      data: { config: { title: "Hero v2", ctas: [] } },
    });
    expect(edit.status()).toBe(200);
    const editBody = await edit.json();
    expect(editBody.draft).toBe(true); // flag aditivo (auto-init incluido)

    // Live INTACTO + drafts llenos + estado de página seteado
    const liveMid = await pool.query(
      `SELECT id, config FROM marketing_sections WHERE page_id = $1 ORDER BY sort_order, created_at, id`,
      [page.id]
    );
    expect(liveMid.rows.map((r) => r.id)).toEqual(liveIdsBefore);
    expect(liveMid.rows[0].config.title).toBe("Hero v1");

    const draftsMid = await pool.query(
      `SELECT section_id FROM marketing_section_drafts WHERE page_id = $1 ORDER BY sort_order, created_at, id`,
      [page.id]
    );
    expect(draftsMid.rows).toHaveLength(2); // id-equality: reutiliza los uuids live
    expect(draftsMid.rows.map((r) => r.section_id)).toEqual(liveIdsBefore);

    const pageState = await pool.query(
      `SELECT draft_started_at FROM marketing_pages WHERE id = $1`,
      [page.id]
    );
    expect(pageState.rows[0].draft_started_at).not.toBeNull();

    // GET devuelve hasDraft + secciones DRAFT (O2/O3)
    const detail = await ctx!.get(`/api/admin/marketing/pages/${page.id}`);
    expect(detail.status()).toBe(200);
    const detailBody = await detail.json();
    expect(detailBody.hasDraft).toBe(true);
    expect(detailBody.sections[0].config.title).toBe("Hero v2");

    // ── publish → live reflejado, uuids PRESERVADOS, draft limpio ───────
    const published = await ctx!.post(`/api/admin/marketing/pages/${page.id}/draft/publish`);
    expect(published.status()).toBe(200);
    const pubBody = await published.json();
    expect(pubBody).toEqual({
      ok: true,
      hasDraft: false,
      promoted: true,
      stats: { updated: 2, created: 0, removed: 0 },
    });

    const liveAfter = await pool.query(
      `SELECT id, config FROM marketing_sections WHERE page_id = $1 ORDER BY sort_order, created_at, id`,
      [page.id]
    );
    expect(liveAfter.rows.map((r) => r.id)).toEqual(liveIdsBefore); // uuids estables
    expect(liveAfter.rows[0].config.title).toBe("Hero v2");

    const draftsAfter = await pool.query(
      `SELECT count(*)::int AS n FROM marketing_section_drafts WHERE page_id = $1`,
      [page.id]
    );
    expect(draftsAfter.rows[0].n).toBe(0);
    const cleared = await pool.query(
      `SELECT draft_started_at FROM marketing_pages WHERE id = $1`,
      [page.id]
    );
    expect(cleared.rows[0].draft_started_at).toBeNull();

    // ── audits: draft_auto_created + draft_published con el admin como actor ──
    const autoAudit = await pool.query(
      `SELECT user_id, new_values, metadata FROM audit_logs
       WHERE action_type = 'CREATE' AND entity_name = 'marketing_page_draft' AND entity_id = $1`,
      [page.id]
    );
    expect(autoAudit.rows).toHaveLength(1);
    expect(autoAudit.rows[0].user_id).toBe(adminId);
    expect(autoAudit.rows[0].new_values.sectionCount).toBe(2);
    expect(autoAudit.rows[0].metadata.action).toBe("draft_auto_created");

    const pubAudit = await pool.query(
      `SELECT user_id, metadata FROM audit_logs
       WHERE action_type = 'UPDATE' AND entity_name = 'marketing_page_draft' AND entity_id = $1`,
      [page.id]
    );
    expect(pubAudit.rows).toHaveLength(1);
    expect(pubAudit.rows[0].user_id).toBe(adminId);
    expect(pubAudit.rows[0].metadata.action).toBe("draft_published");

    // ── publish idempotente: promoted:false y CERO audit nuevo ─────────
    const again = await ctx!.post(`/api/admin/marketing/pages/${page.id}/draft/publish`);
    expect(again.status()).toBe(200);
    expect(await again.json()).toEqual({
      ok: true,
      hasDraft: false,
      promoted: false,
      stats: { updated: 0, created: 0, removed: 0 },
    });
    const pubAuditAgain = await pool.query(
      `SELECT count(*)::int AS n FROM audit_logs
       WHERE action_type = 'UPDATE' AND entity_name = 'marketing_page_draft' AND entity_id = $1`,
      [page.id]
    );
    expect(pubAuditAgain.rows[0].n).toBe(1); // sin mutación → sin audit (auth-impact §3)

    // ── discard: recrear draft, descartar → live intacto, cero efecto público ──
    const edit2 = await ctx!.patch(`/api/admin/marketing/pages/${page.id}/sections/${heroSection.id}`, {
      data: { config: { title: "Hero v3", ctas: [] } },
    });
    expect((await edit2.json()).draft).toBe(true);

    const discarded = await ctx!.post(`/api/admin/marketing/pages/${page.id}/draft/discard`);
    expect(discarded.status()).toBe(200);
    expect(await discarded.json()).toEqual({ ok: true, hasDraft: false });

    const livePostDiscard = await pool.query(
      `SELECT config FROM marketing_sections WHERE page_id = $1 ORDER BY sort_order, created_at, id`,
      [page.id]
    );
    expect(livePostDiscard.rows[0].config.title).toBe("Hero v2"); // nunca v3
    const discardAudit = await pool.query(
      `SELECT user_id FROM audit_logs
       WHERE action_type = 'DELETE' AND entity_name = 'marketing_page_draft' AND entity_id = $1`,
      [page.id]
    );
    expect(discardAudit.rows).toHaveLength(1);
    expect(discardAudit.rows[0].user_id).toBe(adminId);

    // ── despublicar con draft → clearDraft en la MISMA tx (discard_on_unpublish) ──
    const edit3 = await ctx!.patch(`/api/admin/marketing/pages/${page.id}/sections/${heroSection.id}`, {
      data: { config: { title: "Hero v4", ctas: [] } },
    });
    expect((await edit3.json()).draft).toBe(true);

    const unpublish = await ctx!.patch(`/api/admin/marketing/pages/${page.id}`, {
      data: { status: "draft" },
    });
    expect(unpublish.status()).toBe(200);
    const unpublishState = await pool.query(
      `SELECT draft_started_at FROM marketing_pages WHERE id = $1`,
      [page.id]
    );
    expect(unpublishState.rows[0].draft_started_at).toBeNull();
    const unpublishDrafts = await pool.query(
      `SELECT count(*)::int AS n FROM marketing_section_drafts WHERE page_id = $1`,
      [page.id]
    );
    expect(unpublishDrafts.rows[0].n).toBe(0);
    const unpublishAudit = await pool.query(
      `SELECT metadata FROM audit_logs
       WHERE action_type = 'UPDATE' AND entity_name = 'marketing_page_draft' AND entity_id = $1
         AND metadata->>'action' = 'discard_on_unpublish'`,
      [page.id]
    );
    expect(unpublishAudit.rows).toHaveLength(1);
  });
});
