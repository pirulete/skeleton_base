/**
 * POST /api/auth/callback/credentials — rate limit del wrapper de Auth.js
 * (fix Fase 0.2).
 *
 * El preflight /api/auth/signin ya tenía rate-limit, pero el callback es
 * alcanzable DIRECTAMENTE (el helper signIn lo usa siempre): sin el wrapper,
 * un atacante hacía brute-force ilimitado por IP. Verifica:
 *  - 429 en el 11º intento directo (bucket `credentials`, límite 10)
 *  - las respuestas previas son rechazos de Auth.js, no 500
 *  - otra IP no está afectada (bucket por IP)
 * @group api
 */
import { test, expect, request as pwRequest } from "@playwright/test";
import { BASE_URL, serverUp } from "./helpers";

test.describe("POST /api/auth/callback/credentials — rate limit (bypass del preflight)", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("429 en el 11º intento directo al callback", async () => {
    // IP única por ejecución: el bucket dura 1h en memoria del server.
    const ip = `10.77.${(Date.now() % 100) + 1}.${(Date.now() % 150) + 10}`;
    const ctx = await pwRequest.newContext({
      baseURL: BASE_URL,
      extraHTTPHeaders: { "x-forwarded-for": ip },
    });

    try {
      let got429 = false;
      let sawAuthRejection = false;

      for (let i = 0; i < 12 && !got429; i++) {
        const res = await ctx.post("/api/auth/callback/credentials", {
          form: {
            email: `rl-${Date.now()}-${i}@nobody.test`,
            password: "wrong-password-123",
            redirect: "false",
          },
        });

        if (res.status() === 429) {
          got429 = true;
          expect(res.headers()["retry-after"]).toBeTruthy();
          const body = await res.json();
          expect(body.error).toContain("Demasiados intentos");
        } else {
          // Auth.js rechaza la credencial: JSON de error o redirect al login
          expect([200, 301, 302, 303, 400, 401, 403]).toContain(res.status());
          sawAuthRejection = true;
        }
      }

      expect(got429).toBe(true);
      // El límite vino del wrapper (hubo rechazos de Auth.js antes del 429)
      expect(sawAuthRejection).toBe(true);
    } finally {
      await ctx.dispose();
    }
  });

  test("bucket por IP: otra IP no está afectada", async () => {
    const otherIp = `10.76.${(Date.now() % 100) + 1}.${(Date.now() % 150) + 10}`;
    const ctx = await pwRequest.newContext({
      baseURL: BASE_URL,
      extraHTTPHeaders: { "x-forwarded-for": otherIp },
    });

    try {
      const res = await ctx.post("/api/auth/callback/credentials", {
        form: {
          email: `rl-other-${Date.now()}@nobody.test`,
          password: "wrong-password-123",
          redirect: "false",
        },
      });
      expect(res.status()).not.toBe(429);
    } finally {
      await ctx.dispose();
    }
  });

  test("las demás subrutas Auth.js no quedan rate-limited (csrf + session)", async () => {
    const ip = `10.75.${(Date.now() % 100) + 1}.${(Date.now() % 150) + 10}`;
    const ctx = await pwRequest.newContext({
      baseURL: BASE_URL,
      extraHTTPHeaders: { "x-forwarded-for": ip },
    });

    try {
      for (let i = 0; i < 3; i++) {
        const csrf = await ctx.get("/api/auth/csrf");
        expect(csrf.ok()).toBe(true);
        const session = await ctx.get("/api/auth/session");
        expect([200, 401]).toContain(session.status());
      }
    } finally {
      await ctx.dispose();
    }
  });
});
