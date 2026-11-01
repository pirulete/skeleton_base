/**
 * Happy-path de Sesiones del back-office (SQL real contra PG local/NeonDB).
 * Cubre: crear 2 sesiones vía SQL → GET list 200 (filas + total + sin token)
 * → revoke 1 → 200 + doble revoke 404 → revoke por usuario → revokedCount
 * → settings GET/PUT 200 + fila session_config + audit rows reales.
 * Sin aserciones 401/403 (viven en guard.spec.ts — ratio gate).
 * Skips ambientales: sin DATABASE_URL (todo el archivo), servidor caído.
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
} from "../marketing/helpers";

const ADMIN_EMAIL = `admin-sessions-${Date.now()}@test.local`;
const TARGET_EMAIL = `sessions-target-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";

const HAS_DB = Boolean(process.env.DATABASE_URL);

test.describe("Admin sessions — happy-path", () => {
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL (SQL real contra PG local/NeonDB)", () => {});
    return;
  }

  let ctx: Awaited<ReturnType<typeof createAdminContext>> | null = null;
  let adminId = "";
  let targetId = "";
  const sessionIds: string[] = [];

  test.beforeAll(async () => {
    await createUser({ role: "SUPER_ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
    await createUser({ role: "USER", email: TARGET_EMAIL, password: PASSWORD });
    ctx = await createAdminContext(ADMIN_EMAIL, PASSWORD);
    const pool = getPool();
    const { rows } = await pool.query(`SELECT id FROM users WHERE email = $1`, [ADMIN_EMAIL]);
    adminId = rows[0]?.id ?? "";
    const { rows: targetRows } = await pool.query(`SELECT id FROM users WHERE email = $1`, [TARGET_EMAIL]);
    targetId = targetRows[0]?.id ?? "";

    // 2 sesiones SQL directas para el target (tokens ficticios, expires futuro).
    for (const n of [1, 2]) {
      const { rows: ins } = await pool.query(
        `INSERT INTO sessions (id, user_id, token, expires_at, device_info, ip_address, created_at, last_activity_at)
         VALUES (gen_random_uuid(), $1, $2, now() + interval '1 hour', 'test-device', '10.0.0.1', now(), now())
         RETURNING id`,
        [targetId, `fake-token-${Date.now()}-${n}`]
      );
      sessionIds.push(ins[0].id);
    }
  });

  test.afterAll(async () => {
    await ctx?.dispose();
    const pool = getPool();
    if (adminId) {
      await pool
        .query(`DELETE FROM audit_logs WHERE user_id = $1 AND action_type IN ('SESSIONS_REVOKED', 'SESSION_CONFIG_UPDATED')`, [adminId])
        .catch(() => undefined);
    }
    await pool
      .query(`DELETE FROM sessions WHERE user_id = $1`, [targetId])
      .catch(() => undefined);
    await deleteUserByEmail(TARGET_EMAIL).catch(() => undefined);
    await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
  });

  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("GET list 200 (filas + total, sin token) → revoke 1 → 404 doble revoke", async () => {
    const list = await ctx!.get(`/api/admin/sessions?userId=${targetId}`);
    expect(list.status()).toBe(200);
    const { sessions, total } = await list.json();
    expect(total).toBeGreaterThanOrEqual(2);
    const mine = sessions.filter((s: { userId: string }) => s.userId === targetId);
    expect(mine).toHaveLength(2);
    // Select seguro: el token jamás aparece en la respuesta.
    for (const s of mine) {
      expect(s).not.toHaveProperty("token");
      expect(s.status).toBe("active");
      expect(typeof s.userEmail).toBe("string");
    }

    // Revoke 1 → 200 con el shape del contrato.
    const revoke = await ctx!.post(`/api/admin/sessions/${sessionIds[0]}/revoke`);
    expect(revoke.status()).toBe(200);
    const body = await revoke.json();
    expect(body.ok).toBe(true);
    expect(body.revoked).toBe(1);
    expect(body.session.id).toBe(sessionIds[0]);
    expect(body.session.userId).toBe(targetId);

    // SQL real: la fila desapareció.
    const { rows } = await getPool().query(`SELECT id FROM sessions WHERE id = $1`, [sessionIds[0]]);
    expect(rows).toHaveLength(0);

    // Doble revoke → 404.
    const again = await ctx!.post(`/api/admin/sessions/${sessionIds[0]}/revoke`);
    expect(again.status()).toBe(404);
  });

  test("revoke por usuario → 200 revokedCount + audit batch real", async () => {
    const revokeAll = await ctx!.post(`/api/admin/sessions/user/${targetId}/revoke`);
    expect(revokeAll.status()).toBe(200);
    const body = await revokeAll.json();
    expect(body.ok).toBe(true);
    expect(body.revokedCount).toBeGreaterThanOrEqual(1);

    // SQL real: sin sesiones del target.
    const { rows } = await getPool().query(`SELECT id FROM sessions WHERE user_id = $1`, [targetId]);
    expect(rows).toHaveLength(0);

    // Audit SESSIONS_REVOKED real con metadata batch.
    const { rows: audit } = await getPool().query(
      `SELECT metadata FROM audit_logs
       WHERE action_type = 'SESSIONS_REVOKED' AND user_id = $1
       ORDER BY created_at DESC LIMIT 1`,
      [adminId]
    );
    expect(audit.length).toBeGreaterThan(0);
    expect(audit[0].metadata?.targetUserId).toBe(targetId);
    expect(Number(audit[0].metadata?.count)).toBeGreaterThanOrEqual(1);
  });

  test("settings GET/PUT 200 + fila session_config + audit SESSION_CONFIG_UPDATED", async () => {
    const before = await ctx!.get("/api/admin/session-settings");
    expect(before.status()).toBe(200);
    const { accessTokenTtl: original } = await before.json();
    expect(typeof original).toBe("number");

    const put = await ctx!.put("/api/admin/session-settings", {
      data: { accessTokenTtl: 42 },
    });
    expect(put.status()).toBe(200);
    const body = await put.json();
    expect(body.ok).toBe(true);
    expect(body.settings.accessTokenTtl).toBe(42);

    // GET refleja el nuevo valor + fila real en session_config.
    const after = await ctx!.get("/api/admin/session-settings");
    expect((await after.json()).accessTokenTtl).toBe(42);
    const { rows } = await getPool().query(
      `SELECT access_token_ttl FROM session_config ORDER BY created_at DESC LIMIT 1`
    );
    expect(rows[0].access_token_ttl).toBe(42);

    // Audit real con from/to.
    const { rows: audit } = await getPool().query(
      `SELECT old_values, new_values FROM audit_logs
       WHERE action_type = 'SESSION_CONFIG_UPDATED' AND user_id = $1
       ORDER BY created_at DESC LIMIT 1`,
      [adminId]
    );
    expect(audit.length).toBeGreaterThan(0);
    expect(audit[0].new_values).toEqual({ accessTokenTtl: 42 });

    // Restaurar el valor original (hermeticidad del singleton).
    const restore = await ctx!.put("/api/admin/session-settings", {
      data: { accessTokenTtl: original },
    });
    expect(restore.status()).toBe(200);
  });
});
