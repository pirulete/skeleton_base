/**
 * Happy-path del register con SQL real (deuda A11, Fase L).
 * POST /api/auth/register → 201 → fila TEMPORARY en users (SQL real).
 * Skip graceful sin DATABASE_URL o sin servidor.
 * @group api
 */
import { test, expect } from "@playwright/test";
import { BASE_URL, HAS_DB, getPool, serverUp, uniqueIp, cleanupTestUser } from "./helpers";

const EMAIL = `register-happy-${Date.now()}@test.local`;
const PASSWORD = "HappyPass123!";

test.describe("POST /api/auth/register — happy-path con SQL real", () => {
  test.skip(!HAS_DB, "Requiere DATABASE_URL (SQL real contra PG local/NeonDB)");

  test("register → 201 + usuario TEMPORARY en DB", async ({ request }) => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);

    const res = await request.post(`${BASE_URL}/api/auth/register`, {
      data: { email: EMAIL, password: PASSWORD, firstName: "Reg", lastName: "Happy" },
      headers: { "x-forwarded-for": uniqueIp() },
    });
    expect(res.status()).toBe(201);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.email).toBe(EMAIL);

    const { rows } = await getPool().query(
      `SELECT status, password_hash FROM users WHERE email = $1`,
      [EMAIL.toLowerCase()]
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("TEMPORARY");
    expect(rows[0].password_hash).toMatch(/^\$2[aby]\$/);
  });

  test("400 email duplicado (mismo email, segunda vez)", async ({ request }) => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);

    const res = await request.post(`${BASE_URL}/api/auth/register`, {
      data: { email: EMAIL, password: PASSWORD, firstName: "Dup", lastName: "Register" },
      headers: { "x-forwarded-for": uniqueIp() },
    });
    expect(res.status()).toBe(400);
    expect(await res.json()).toHaveProperty("error", "Este email ya está registrado");
  });

  test.afterAll(async () => {
    if (!HAS_DB) return;
    await cleanupTestUser(EMAIL);
  });
});
