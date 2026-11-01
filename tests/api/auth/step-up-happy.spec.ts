/**
 * Happy-path del step-up re-auth con SQL real contra PG local/NeonDB.
 * Cubre: PATCH role SIN step-up → 403 STEP_UP_REQUIRED → verify 200 (cookie
 * httpOnly firmada) → retry PATCH role → 200 → audit STEP_UP_VERIFIED real.
 * Skip ambiental: sin DATABASE_URL o sin servidor en BASE_URL.
 * La verify usa IP única (x-forwarded-for) para no compartir el bucket de
 * rate limit (5 intentos/IP) con el resto de la suite.
 * @group api
 */
import { test, expect } from "@playwright/test";
import { BASE_URL, HAS_DB, uniqueIp } from "./helpers";
import {
  createAdminContext,
  createUser,
  deleteUserByEmail,
  getPool,
  serverUp,
} from "../admin/marketing/helpers";

const ADMIN_EMAIL = `stepup-happy-admin-${Date.now()}@test.local`;
const TARGET_EMAIL = `stepup-happy-target-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";

test.describe("Step-up — happy-path", () => {
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL (SQL real contra PG local/NeonDB)", () => {});
    return;
  }

  let ctx: Awaited<ReturnType<typeof createAdminContext>> | null = null;
  let adminId = "";
  let targetId = "";

  test.beforeAll(async () => {
    await createUser({ role: "SUPER_ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
    await createUser({ role: "USER", email: TARGET_EMAIL, password: PASSWORD });
    ctx = await createAdminContext(ADMIN_EMAIL, PASSWORD);
    const pool = getPool();
    const { rows } = await pool.query(`SELECT id FROM users WHERE email = $1`, [ADMIN_EMAIL]);
    adminId = rows[0]?.id ?? "";
    const { rows: targetRows } = await pool.query(`SELECT id FROM users WHERE email = $1`, [TARGET_EMAIL]);
    targetId = targetRows[0]?.id ?? "";
  });

  test.afterAll(async () => {
    await ctx?.dispose();
    const pool = getPool();
    if (adminId) {
      await pool
        .query(`DELETE FROM audit_logs WHERE user_id = $1 AND action_type = 'STEP_UP_VERIFIED'`, [adminId])
        .catch(() => undefined);
      await pool
        .query(
          `DELETE FROM audit_logs WHERE entity_name = 'user' AND entity_id = $1 AND action_type = 'UPDATE'`,
          [targetId]
        )
        .catch(() => undefined);
    }
    await deleteUserByEmail(TARGET_EMAIL).catch(() => undefined);
    await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
  });

  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("403 sin step-up → verify 200 (cookie) → retry PATCH role 200 + audit STEP_UP_VERIFIED", async () => {
    // 1. Sin step-up ⇒ 403 (guard inmediatamente después de guardAdmin).
    const denied = await ctx!.patch(`/api/admin/users/${targetId}/role`, { data: { role: "EDITOR" } });
    expect(denied.status()).toBe(403);
    expect((await denied.json()).code).toBe("STEP_UP_REQUIRED");

    // 2. Verify con password correcto ⇒ 200 + cookie httpOnly firmada.
    const verify = await ctx!.post("/api/auth/step-up/verify", {
      data: { password: PASSWORD, action: "user_role_change" },
      headers: { "x-forwarded-for": uniqueIp() },
    });
    expect(verify.status()).toBe(200);
    const body = await verify.json();
    expect(body.ok).toBe(true);
    expect(typeof body.stepUpVerifiedAt).toBe("number");
    expect(new Date(body.expiresAt).getTime()).toBeGreaterThan(Date.now());

    const setCookie = verify.headers()["set-cookie"] ?? "";
    expect(setCookie).toContain("step_up_verified=");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie.toLowerCase()).toContain("samesite=lax");

    // 3. Retry con la cookie en el contexto ⇒ 200 y el rol persiste (SQL real).
    const ok = await ctx!.patch(`/api/admin/users/${targetId}/role`, { data: { role: "EDITOR" } });
    expect(ok.status()).toBe(200);
    expect((await ok.json()).user.role).toBe("EDITOR");

    const { rows } = await getPool().query(`SELECT role FROM users WHERE id = $1`, [targetId]);
    expect(rows[0].role).toBe("EDITOR");

    // 4. Audit STEP_UP_VERIFIED real (evento nuevo Fase N) con la action metadata.
    const { rows: audit } = await getPool().query(
      `SELECT user_id, metadata FROM audit_logs
       WHERE action_type = 'STEP_UP_VERIFIED' AND user_id = $1
       ORDER BY created_at DESC LIMIT 1`,
      [adminId]
    );
    expect(audit.length).toBeGreaterThan(0);
    expect(audit[0].user_id).toBe(adminId);
    expect(audit[0].metadata?.action).toBe("user_role_change");
  });
});
