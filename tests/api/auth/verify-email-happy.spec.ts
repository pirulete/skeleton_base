/**
 * Happy-path de verify-email con SQL real (deuda A11, Fase L).
 * Inserta usuario TEMPORARY + OTP en email_verifications → POST verify-email
 * → 200 + status ACTIVE en DB + audit VERIFY_EMAIL.
 * Skip graceful sin DATABASE_URL o sin servidor.
 * @group api
 */
import { test, expect } from "@playwright/test";
import bcrypt from "bcryptjs";
import { BASE_URL, HAS_DB, cleanupTestUser, getPool, serverUp, uniqueIp } from "./helpers";

const EMAIL = `verify-happy-${Date.now()}@test.local`;
const PASSWORD = "HappyPass123!";
const CODE = "123456";

test.describe("POST /api/auth/verify-email — happy-path con SQL real", () => {
  test.skip(!HAS_DB, "Requiere DATABASE_URL (SQL real contra PG local/NeonDB)");

  let userId = "";

  test.beforeAll(async () => {
    const hash = await bcrypt.hash(PASSWORD, 10);
    const { rows } = await getPool().query<{ id: string }>(
      `INSERT INTO users (id, email, first_name, last_name, password_hash, status, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, 'Verify', 'Happy', $2, 'TEMPORARY', now(), now())
       RETURNING id`,
      [EMAIL.toLowerCase(), hash]
    );
    userId = rows[0].id;
    await getPool().query(
      `INSERT INTO email_verifications (email, code, expires_at, created_at)
       VALUES ($1, $2, now() + interval '15 minutes', now())`,
      [EMAIL.toLowerCase(), CODE]
    );
  });

  test.afterAll(async () => {
    if (!HAS_DB) return;
    await getPool().query(`DELETE FROM email_verifications WHERE email = $1`, [EMAIL.toLowerCase()]).catch(() => undefined);
    await cleanupTestUser(EMAIL, userId);
  });

  test("verify-email → 200 + ACTIVE en DB + audit VERIFY_EMAIL", async ({ request }) => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);

    const res = await request.post(`${BASE_URL}/api/auth/verify-email`, {
      data: { email: EMAIL, code: CODE },
      headers: { "x-forwarded-for": uniqueIp() },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.user.status).toBe("ACTIVE");

    const { rows } = await getPool().query(
      `SELECT status, email_verified_at FROM users WHERE id = $1`,
      [userId]
    );
    expect(rows[0].status).toBe("ACTIVE");
    expect(rows[0].email_verified_at).not.toBeNull();

    const audit = await getPool().query(
      `SELECT id FROM audit_logs WHERE action_type = 'VERIFY_EMAIL' AND entity_id = $1`,
      [userId]
    );
    expect(audit.rows.length).toBeGreaterThan(0);
  });

  test("400 código inválido (ya no hay OTP válido tras el verify)", async ({ request }) => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);

    const res = await request.post(`${BASE_URL}/api/auth/verify-email`, {
      data: { email: EMAIL, code: "999999" },
      headers: { "x-forwarded-for": uniqueIp() },
    });
    expect(res.status()).toBe(400);
  });
});
