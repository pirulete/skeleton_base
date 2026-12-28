/**
 * Happy-path de reset-password con SQL real (fix anti-account-takeover Fase 0.1).
 * Usuario ACTIVE + OTP real en DB → POST reset-password {email, code, …} →
 * 200 + password re-hasheada + status TEMPORARY + OTP consumido (SQL real).
 * Skip graceful sin DATABASE_URL o sin servidor.
 * @group api
 */
import { test, expect } from "@playwright/test";
import bcrypt from "bcryptjs";
import {
  BASE_URL,
  HAS_DB,
  cleanupTestUser,
  cleanupVerifications,
  getPool,
  insertUser,
  insertVerificationCode,
  serverUp,
  uniqueIp,
} from "./helpers";

const EMAIL = `reset-happy-${Date.now()}@test.local`;
const OLD_PASSWORD = "OldPass123!";
const NEW_PASSWORD = "NewReset456!";

test.describe("POST /api/auth/reset-password — happy-path con SQL real", () => {
  test.skip(!HAS_DB, "Requiere DATABASE_URL (SQL real contra PG local/NeonDB)");

  let userId: string | undefined;

  test.beforeAll(async () => {
    userId = await insertUser({ email: EMAIL, password: OLD_PASSWORD, status: "ACTIVE" });
  });

  test.afterAll(async () => {
    if (!HAS_DB) return;
    await cleanupVerifications(EMAIL);
    await cleanupTestUser(EMAIL, userId);
  });

  test("reset con código válido → 200 + pass nueva + TEMPORARY + OTP consumido", async ({
    request,
  }) => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);

    const code = await insertVerificationCode(EMAIL);

    const res = await request.post(`${BASE_URL}/api/auth/reset-password`, {
      data: {
        email: EMAIL,
        code,
        newPassword: NEW_PASSWORD,
        confirmPassword: NEW_PASSWORD,
      },
      headers: { "x-forwarded-for": uniqueIp() },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.status).toBe("TEMPORARY");

    const { rows } = await getPool().query(
      `SELECT status, password_hash FROM users WHERE id = $1`,
      [userId]
    );
    expect(rows[0].status).toBe("TEMPORARY");
    expect(await bcrypt.compare(NEW_PASSWORD, rows[0].password_hash)).toBe(true);
    expect(await bcrypt.compare(OLD_PASSWORD, rows[0].password_hash)).toBe(false);

    // Consumo único: el código ya no existe tras aplicar la contraseña.
    const otp = await getPool().query(
      `SELECT code FROM email_verifications WHERE email = $1`,
      [EMAIL.toLowerCase()]
    );
    expect(otp.rows).toHaveLength(0);
  });

  test("código ya consumido (reintento) → 400, contraseña intacta", async ({ request }) => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);

    const res = await request.post(`${BASE_URL}/api/auth/reset-password`, {
      data: {
        email: EMAIL,
        code: "000000",
        newPassword: "Attacker999!",
        confirmPassword: "Attacker999!",
      },
      headers: { "x-forwarded-for": uniqueIp() },
    });
    expect(res.status()).toBe(400);

    const { rows } = await getPool().query(
      `SELECT password_hash FROM users WHERE id = $1`,
      [userId]
    );
    expect(await bcrypt.compare(NEW_PASSWORD, rows[0].password_hash)).toBe(true);
  });
});
