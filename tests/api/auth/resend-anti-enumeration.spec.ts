/**
 * Anti-enumeración de resend-code (Fase M, D5).
 * POST /api/auth/resend-code debe responder 200 con body idéntico con o sin
 * email registrado (status + body byte a byte). Skip graceful sin DATABASE_URL
 * o sin servidor.
 * @group api
 */
import { test, expect } from "@playwright/test";
import { BASE_URL, HAS_DB, cleanupTestUser, getPool, insertUser, serverUp, uniqueIp } from "./helpers";

const REGISTERED_EMAIL = `resend-anti-reg-${Date.now()}@test.local`;
const UNREGISTERED_EMAIL = `resend-anti-none-${Date.now()}@test.local`;
const PASSWORD = "AntiEnumPass123!";

test.describe("POST /api/auth/resend-code — anti-enumeración (D5)", () => {
  test.skip(!HAS_DB, "Requiere DATABASE_URL (SQL real contra NeonDB)");

  let ready = false;
  let userId: string | undefined;

  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    if (!ready) {
      userId = await insertUser({ email: REGISTERED_EMAIL, password: PASSWORD, status: "TEMPORARY" });
      ready = true;
    }
  });

  test.afterAll(async () => {
    if (!HAS_DB) return;
    await cleanupTestUser(REGISTERED_EMAIL, userId);
    await getPool().query(
      `DELETE FROM email_verifications WHERE email IN ($1, $2)`,
      [REGISTERED_EMAIL.toLowerCase(), UNREGISTERED_EMAIL.toLowerCase()]
    );
  });

  test("respuesta idéntica (status + body) con y sin email registrado", async ({ request }) => {
    const registered = await request.post(`${BASE_URL}/api/auth/resend-code`, {
      data: { email: REGISTERED_EMAIL },
      headers: { "x-forwarded-for": uniqueIp() },
    });
    const unregistered = await request.post(`${BASE_URL}/api/auth/resend-code`, {
      data: { email: UNREGISTERED_EMAIL },
      headers: { "x-forwarded-for": uniqueIp() },
    });

    expect(registered.status()).toBe(200);
    expect(unregistered.status()).toBe(200);

    const registeredBody = await registered.json();
    const unregisteredBody = await unregistered.json();

    expect(registeredBody).toEqual(unregisteredBody);
    expect(registeredBody).toEqual({
      success: true,
      message: "Si el correo existe, se enviaron instrucciones.",
    });
    // Sin campos residuales que filtran existencia (isExistingCode / code)
    expect(registeredBody.isExistingCode).toBeUndefined();
    expect(registeredBody.code).toBeUndefined();
  });

  test("email NO registrado no crea fila en email_verifications", async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/auth/resend-code`, {
      data: { email: UNREGISTERED_EMAIL },
      headers: { "x-forwarded-for": uniqueIp() },
    });
    expect(res.status()).toBe(200);

    const { rows } = await getPool().query(
      `SELECT id FROM email_verifications WHERE email = $1`,
      [UNREGISTERED_EMAIL.toLowerCase()]
    );
    expect(rows.length).toBe(0);
  });
});
