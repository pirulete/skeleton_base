/**
 * Happy-path de forgot-password con SQL real (fix anti-account-takeover Fase 0.1).
 * Usuario ACTIVE → POST forgot-password (SOLO email) → 200 genérico (D6
 * anti-enumeración) + OTP persistido + password y status INTACTOS (antes este
 * endpoint cambiaba la contraseña con solo el email = account takeover).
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
  serverUp,
  uniqueIp,
} from "./helpers";

const EMAIL = `forgot-happy-${Date.now()}@test.local`;
const PASSWORD = "OldPass123!";

test.describe("POST /api/auth/forgot-password — happy-path con SQL real", () => {
  test.skip(!HAS_DB, "Requiere DATABASE_URL (SQL real contra PG local/NeonDB)");

  let userId: string | undefined;

  test.beforeAll(async () => {
    userId = await insertUser({ email: EMAIL, password: PASSWORD, status: "ACTIVE" });
  });

  test.afterAll(async () => {
    if (!HAS_DB) return;
    await cleanupVerifications(EMAIL);
    await cleanupTestUser(EMAIL, userId);
  });

  test("forgot (solo email) → 200 genérico + OTP en DB + pass y status intactos", async ({
    request,
  }) => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);

    const res = await request.post(`${BASE_URL}/api/auth/forgot-password`, {
      data: { email: EMAIL },
      headers: { "x-forwarded-for": uniqueIp() },
    });
    expect(res.status()).toBe(200);
    // D6: mismo copy genérico que el camino sin usuario (sin oráculo).
    expect(await res.json()).toEqual({
      success: true,
      message: "Si el correo existe, se enviaron instrucciones.",
    });

    // El contrato NUEVO no muta: password y status quedan como estaban.
    const { rows } = await getPool().query(
      `SELECT status, password_hash FROM users WHERE id = $1`,
      [userId]
    );
    expect(rows[0].status).toBe("ACTIVE");
    expect(await bcrypt.compare(PASSWORD, rows[0].password_hash)).toBe(true);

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
      data: { email: `ghost-forgot-${Date.now()}@test.local` },
      headers: { "x-forwarded-for": uniqueIp() },
    });
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      message: "Si el correo existe, se enviaron instrucciones.",
    });
  });
});
