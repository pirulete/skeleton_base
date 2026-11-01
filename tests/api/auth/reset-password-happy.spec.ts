/**
 * Happy-path de reset-password con SQL real (deuda A11, Fase L).
 * Usuario ACTIVE → POST reset-password → 200 + password re-hasheada +
 * status TEMPORARY (SQL real). Skip graceful sin DATABASE_URL o sin servidor.
 * @group api
 */
import { test, expect } from "@playwright/test";
import bcrypt from "bcryptjs";
import { BASE_URL, HAS_DB, cleanupTestUser, getPool, insertUser, serverUp, uniqueIp } from "./helpers";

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
    await cleanupTestUser(EMAIL, userId);
  });

  test("reset → 200 + pass nueva + TEMPORARY en DB", async ({ request }) => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);

    const res = await request.post(`${BASE_URL}/api/auth/reset-password`, {
      data: { email: EMAIL, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD },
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
  });

  test("400 email no registrado", async ({ request }) => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);

    const res = await request.post(`${BASE_URL}/api/auth/reset-password`, {
      data: {
        email: `ghost-reset-${Date.now()}@test.local`,
        newPassword: NEW_PASSWORD,
        confirmPassword: NEW_PASSWORD,
      },
      headers: { "x-forwarded-for": uniqueIp() },
    });
    expect(res.status()).toBe(400);
  });
});
