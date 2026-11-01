/**
 * Happy-path de resend-code con SQL real (deuda A11, Fase L).
 * Usuario TEMPORARY registrado → POST resend-code → 200 genérico (D5) +
 * OTP persistido en email_verifications (SQL real). El spec anti-enumeración
 * cubre el shape idéntico; este cubre el efecto en DB del camino registrado.
 * Skip graceful sin DATABASE_URL o sin servidor.
 * @group api
 */
import { test, expect } from "@playwright/test";
import { BASE_URL, HAS_DB, cleanupTestUser, getPool, insertUser, serverUp, uniqueIp } from "./helpers";

const EMAIL = `resend-happy-${Date.now()}@test.local`;
const PASSWORD = "HappyPass123!";

test.describe("POST /api/auth/resend-code — happy-path con SQL real", () => {
  test.skip(!HAS_DB, "Requiere DATABASE_URL (SQL real contra PG local/NeonDB)");

  let userId: string | undefined;

  test.beforeAll(async () => {
    userId = await insertUser({ email: EMAIL, password: PASSWORD, status: "TEMPORARY" });
  });

  test.afterAll(async () => {
    if (!HAS_DB) return;
    await getPool().query(`DELETE FROM email_verifications WHERE email = $1`, [EMAIL.toLowerCase()]).catch(() => undefined);
    await cleanupTestUser(EMAIL, userId);
  });

  test("resend → 200 genérico + OTP de 6 dígitos persistido en DB", async ({ request }) => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);

    const res = await request.post(`${BASE_URL}/api/auth/resend-code`, {
      data: { email: EMAIL },
      headers: { "x-forwarded-for": uniqueIp() },
    });
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      message: "Si el correo existe, se enviaron instrucciones.",
    });

    const { rows } = await getPool().query(
      `SELECT code, expires_at FROM email_verifications WHERE email = $1`,
      [EMAIL.toLowerCase()]
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].code).toMatch(/^\d{6}$/);
    expect(new Date(rows[0].expires_at).getTime()).toBeGreaterThan(Date.now());
  });

  test("reenvío el mismo día reutiliza el código (no crea una segunda fila)", async ({ request }) => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);

    const before = await getPool().query(
      `SELECT code FROM email_verifications WHERE email = $1`,
      [EMAIL.toLowerCase()]
    );

    const res = await request.post(`${BASE_URL}/api/auth/resend-code`, {
      data: { email: EMAIL },
      headers: { "x-forwarded-for": uniqueIp() },
    });
    expect(res.status()).toBe(200);

    const after = await getPool().query(
      `SELECT code FROM email_verifications WHERE email = $1`,
      [EMAIL.toLowerCase()]
    );
    expect(after.rows).toHaveLength(1);
    expect(after.rows[0].code).toBe(before.rows[0].code);
  });
});
