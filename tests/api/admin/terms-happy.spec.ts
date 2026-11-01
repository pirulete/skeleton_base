/**
 * Happy-path admin terms con SQL real (PG local/NeonDB) — Fase N, §1.1 (AC2):
 * create draft → patch → publish (vigente) → 409 re-edit → publish idempotente
 * → aceptar vía /api/user/terms/accept con la MISMA sesión → acceptances con
 * total y email del aceptante. Limpieza hermética: aceptación, versiones y
 * audit TERMS_* al final (el claim vuelve a false).
 * Skip ambiental: sin DATABASE_URL o sin servidor.
 * @group api
 */
import { test, expect } from "@playwright/test";
import { BASE_URL, HAS_DB, uniqueIp } from "../auth/helpers";
import {
  createAdminContext,
  createUser,
  deleteUserByEmail,
  getPool,
  serverUp,
} from "../admin/marketing/helpers";

const ADMIN_EMAIL = `terms-happy-admin-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";

test.describe("Admin terms — happy-path", () => {
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL (SQL real contra PG local/NeonDB)", () => {});
    return;
  }

  let ctx: Awaited<ReturnType<typeof createAdminContext>> | null = null;
  let adminId = "";

  test.beforeAll(async () => {
    await createUser({ role: "SUPER_ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
    ctx = await createAdminContext(ADMIN_EMAIL, PASSWORD);
    const { rows } = await getPool().query(`SELECT id FROM users WHERE email = $1`, [
      ADMIN_EMAIL,
    ]);
    adminId = rows[0]?.id ?? "";
  });

  test.afterAll(async () => {
    await ctx?.dispose();
    if (!adminId) return;
    const pool = getPool();
    await pool
      .query(
        `DELETE FROM user_terms_acceptance WHERE user_id = $1 AND terms_version_id IN
         (SELECT id FROM terms_versions WHERE title LIKE 'Términos happy-%')`,
        [adminId]
      )
      .catch(() => undefined);
    await pool
      .query(`DELETE FROM terms_versions WHERE title LIKE 'Términos happy-%'`)
      .catch(() => undefined);
    await pool
      .query(
        `DELETE FROM audit_logs WHERE user_id = $1 AND action_type IN
         ('TERMS_ACCEPTED', 'TERMS_VERSION_PUBLISHED')`,
        [adminId]
      )
      .catch(() => undefined);
    await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
  });

  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("create → patch → publish → 409 re-edit → idempotente → accept → aceptaciones", async () => {
    // 1. Create draft (201; isCurrent=0, versionNumber auto).
    const created = await ctx!.post("/api/admin/terms", {
      data: {
        title: `Términos happy-${Date.now()}`,
        content: "Contenido legal de prueba (happy-path API).",
        summary: "Resumen de prueba",
        isBlocking: 1,
      },
    });
    expect(created.status()).toBe(201);
    const { version } = await created.json();
    expect(version.isCurrent).toBe(0);
    expect(version.versionNumber).toBeGreaterThan(0);

    // 2. Patch del draft → 200.
    const patched = await ctx!.patch(`/api/admin/terms/${version.id}`, {
      data: { title: `${version.title} (editada)`, content: "Contenido editado." },
    });
    expect(patched.status()).toBe(200);
    expect((await patched.json()).version.title).toContain("(editada)");

    // 3. Publish → vigente con publishedAt.
    const published = await ctx!.post(`/api/admin/terms/${version.id}/publish`);
    expect(published.status()).toBe(200);
    const pubBody = await published.json();
    expect(pubBody.version.isCurrent).toBe(1);
    expect(pubBody.version.publishedAt).not.toBeNull();

    // Unicidad de vigente (SQL real).
    const { rows: currents } = await getPool().query(
      `SELECT count(*)::int AS n FROM terms_versions WHERE is_current = 1`
    );
    expect(currents[0].n).toBe(1);

    // 4. Re-editar la publicada → 409 ALREADY_PUBLISHED.
    const reEdit = await ctx!.patch(`/api/admin/terms/${version.id}`, {
      data: { title: "Intento post-publish" },
    });
    expect(reEdit.status()).toBe(409);
    expect((await reEdit.json()).code).toBe("ALREADY_PUBLISHED");

    // 5. Publish repetido → idempotente 200 (sin audit duplicado).
    const republish = await ctx!.post(`/api/admin/terms/${version.id}/publish`);
    expect(republish.status()).toBe(200);
    expect((await republish.json()).version.id).toBe(version.id);

    // 6. El propio admin acepta la vigente (endpoint user, sesión misma).
    // Status antes de aceptar ⇒ true con el shape del contrato §1.2 (AC1 API).
    const statusBefore = await ctx!.get("/api/user/terms/status");
    expect(statusBefore.status()).toBe(200);
    const statusBody = await statusBefore.json();
    expect(statusBody.requiresAcceptance).toBe(true);
    expect(statusBody.currentVersion.id).toBe(version.id);
    expect(statusBody.currentVersion.isBlocking).toBe(1);

    const accept = await ctx!.post("/api/user/terms/accept", {
      data: { termsVersionId: version.id },
      headers: { "x-forwarded-for": uniqueIp() },
    });
    expect(accept.status()).toBe(200);
    const acceptanceId = (await accept.json()).acceptance.id as string;
    expect(acceptanceId).toBeTruthy();

    // Status post-aceptar ⇒ false (la sesión deja de estar bloqueada).
    const statusAfter = await ctx!.get("/api/user/terms/status");
    expect((await statusAfter.json()).requiresAcceptance).toBe(false);

    // 7. Re-aceptar → idempotente: MISMA fila, sin duplicado.
    const reAccept = await ctx!.post("/api/user/terms/accept", {
      data: { termsVersionId: version.id },
      headers: { "x-forwarded-for": uniqueIp() },
    });
    expect(reAccept.status()).toBe(200);
    expect((await reAccept.json()).acceptance.id).toBe(acceptanceId);

    const { rows: rowsCount } = await getPool().query(
      `SELECT count(*)::int AS n FROM user_terms_acceptance WHERE terms_version_id = $1`,
      [version.id]
    );
    expect(rowsCount[0].n).toBe(1);

    // 8. Acceptances admin: total 1 con el email del aceptante (join users).
    const acceptances = await ctx!.get(`/api/admin/terms/${version.id}/acceptances`);
    expect(acceptances.status()).toBe(200);
    const list = await acceptances.json();
    expect(list.total).toBe(1);
    expect(list.acceptances[0].email).toBe(ADMIN_EMAIL);
    expect(list.acceptances[0].userId).toBe(adminId);

    // 9. Audit real: TERMS_ACCEPTED exactamente 1 (2ª aceptación no duplica).
    const { rows: audit } = await getPool().query(
      `SELECT count(*)::int AS n FROM audit_logs
       WHERE action_type = 'TERMS_ACCEPTED' AND user_id = $1 AND entity_id = $2`,
      [adminId, version.id]
    );
    expect(audit[0].n).toBe(1);

    const { rows: publishedAudit } = await getPool().query(
      `SELECT count(*)::int AS n FROM audit_logs
       WHERE action_type = 'TERMS_VERSION_PUBLISHED' AND entity_id = $1`,
      [version.id]
    );
    expect(publishedAudit[0].n).toBe(1);
  });
});
