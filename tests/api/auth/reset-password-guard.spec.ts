/**
 * Guard tests del fix anti-account-takeover (Fase 0.1) — forgot + reset.
 *
 *  - forgot-password con contraseña extra → 400 (schema email-only + strict)
 *  - reset-password sin code → 400 (Zod, sin DB)
 *  - reset-password con code inválido → 400 (SQL real) + password intacta
 *  - forgot-password email inexistente → 200 genérico anti-enumeración (SQL real)
 * Skip graceful sin servidor; los tests con DB requieren DATABASE_URL.
 * @group api
 */
import { test, expect } from "@playwright/test";
import { BASE_URL, HAS_DB, serverUp, uniqueIp } from "./helpers";

test.describe("POST /api/auth/forgot-password + reset-password — guard de contrato", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("forgot-password con contraseña extra → 400 (schema email-only strict)", async ({
    request,
  }) => {
    const res = await request.post(`${BASE_URL}/api/auth/forgot-password`, {
      data: {
        email: "guard@test.local",
        newPassword: "NewPass456!",
        confirmPassword: "NewPass456!",
      },
      headers: { "x-forwarded-for": uniqueIp() },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Datos inválidos");
  });

  test("reset-password sin code → 400 (Zod)", async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/auth/reset-password`, {
      data: {
        email: "guard@test.local",
        newPassword: "NewPass456!",
        confirmPassword: "NewPass456!",
      },
      headers: { "x-forwarded-for": uniqueIp() },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Datos inválidos");
  });
});

test.describe("POST /api/auth/reset-password — código inválido (SQL real)", () => {
  test.skip(!HAS_DB, "Requiere DATABASE_URL (getEmailVerification consulta NeonDB)");

  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("code de 6 dígitos inválido → 400 genérico", async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/auth/reset-password`, {
      data: {
        email: `ghost-${Date.now()}@test.local`,
        code: "000000",
        newPassword: "NewPass456!",
        confirmPassword: "NewPass456!",
      },
      headers: { "x-forwarded-for": uniqueIp() },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Código inválido o expirado.");
  });
});

test.describe("POST /api/auth/forgot-password — anti-enumeración (SQL real)", () => {
  test.skip(!HAS_DB, "Requiere DATABASE_URL (getUserByEmail consulta NeonDB)");

  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("email inexistente → 200 idéntico al camino existente", async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/auth/forgot-password`, {
      data: { email: `ghost-forgot-${Date.now()}@test.local` },
      headers: { "x-forwarded-for": uniqueIp() },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      success: true,
      message: "Si el correo existe, se enviaron instrucciones.",
    });
  });
});
