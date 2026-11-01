/**
 * Happy-path de forgot-password con SQL real (deuda A11, Fase L).
 * Usuario ACTIVE → POST forgot-password → 200 genérico (D6 anti-enumeración)
 * + password re-hasheada + status TEMPORARY + OTP persistido (SQL real).
 * Skip graceful sin DATABASE_URL o sin servidor.
 * @group api
 */
import { test, expect } from "@playwright/test";
import bcrypt from "bcryptjs";
import { BASE_URL, HAS_DB, cleanupTestUser, getPool, insertUser, serverUp, uniqueIp } from "./helpers";

const EMAIL = `forgot-happy-${Date.now()}@test.local`;
const OLD_PASSWORD = "OldPass123!";
const NEW_PASSWORD = "NewForgot456!";

test.describe("POST /api/auth/forgot-password — happy-path con SQL real", () => {
  test.skip(!HAS_DB, "Requiere DATABASE_URL (SQL real contra PG local/NeonDB)");

  let userId: string | undefined;

  test.beforeAll(async () => {
    userId = await insertUser({ email: EMAIL, password: OLD_PASSWORD, status: "ACTIVE" });
  });

  test.afterAll(async () => {
    if (!HAS_DB) return;
    await getPool().query(`DELETE FROM email_verifications WHERE email = $1`, [EMAIL.toLowerCase()]).catch(() => undefined);
    await cleanupTestUser(EMAIL, userId);
  });

  test("forgot → 200 genérico + pass nueva + TEMPORARY + OTP en DB", async ({ request }) => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);

    const res = await request.post(`${BASE_URL}/api/auth/forgot-password`, {
      data: { email: EMAIL, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD },
      headers: { "x-forwarded-for": uniqueIp() },
    });
    expect(res.status()).toBe(200);
    // D6: mismo copy genérico que el camino sin usuario (sin oráculo).
    expect(await res.json()).toEqual({
      success: true,
      message: "Si el correo existe, se enviaron instrucciones.",
    });

    const { rows } = await getPool().query(
      `SELECT status, password_hash FROM users WHERE id = $1`,
      [userId]
    );
    expect(rows[0].status).toBe("TEMPORARY");
    expect(await bcrypt.compare(NEW_PASSWORD, rows[0].password_hash)).toBe(true);
    expect(await bcrypt.compare(OLD_PASSWORD, rows[0].password_hash)).toBe(false);

    const otp = await getPool().query(
      `SELECT code FROM email_verifications WHERE email = $1`,
      [EMAIL.toLowerCase()]
    );
    expect(otp.rows).toHaveLength(1);
    expect(otp.rows[0].code).toMatch(/^\d{6}$/);
  });

  test("email no registrado → 200 idéntico (anti-enumeración)", async ({ request }) => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);

    const res = await request.post(`${BASE_URL}/api/auth/forgot-password`, {
      data: {
        email: `ghost-forgot-${Date.now()}@test.local`,
        newPassword: NEW_PASSWORD,
        confirmPassword: NEW_PASSWORD,
      },
      headers: { "x-forwarded-for": uniqueIp() },
    });
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      message: "Si el correo existe, se enviaron instrucciones.",
    });
  });
});
