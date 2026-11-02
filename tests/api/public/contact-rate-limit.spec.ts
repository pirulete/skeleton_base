/**
 * API test — Contact form rate limiting.
 * Verifica que POST /api/public/contact respeta rate limit por IP.
 * Requiere servidor corriendo en PLAYWRIGHT_BASE_URL.
 */
import { test, expect, request as pwRequest } from "@playwright/test";
import { uniqueIp } from "../auth/helpers";

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000";

/** Tope de seguridad del loop: el límite real (PUBLIC_RATE_LIMIT_MAX = 100/60s
 * en lib/rate-limit.ts) debe alcanzarse antes que este tope. */
const MAX_ATTEMPTS = 150;

let serverProbe: Promise<boolean> | null = null;

/** Skip graceful si no hay servidor en BASE_URL (patrón tests/api/auth/helpers). */
function serverUp(): Promise<boolean> {
  if (!serverProbe) {
    serverProbe = fetch(`${BASE_URL}/api/auth/csrf`, { signal: AbortSignal.timeout(2500) })
      .then((res) => res.ok)
      .catch(() => false);
  }
  return serverProbe;
}

test.describe("POST /api/public/contact — Rate limit", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("returns 429 after exceeding rate limit", async () => {
    const ctx = await pwRequest.newContext({ baseURL: BASE_URL });
    try {
      // El spec anterior hardcodeaba 15 requests, pero el límite real es
      // PUBLIC_RATE_LIMIT_MAX = 100 por 60s → nunca se alcanzaba el 429.
      // Ahora: loop hasta el 429 real con tope de seguridad.
      // - uniqueIp() aísla el bucket por IP (patrón signin specs): no se envenena
      //   el bucket compartido 'unknown' que usan el resto de tests.
      // - Payload inválido a propósito: el limiter corre ANTES del parseo, así el
      //   test no INSERTA filas en contact_messages (cero contaminación de DB).
      const ip = uniqueIp();
      let hitLimit = false;
      for (let i = 0; i < MAX_ATTEMPTS; i++) {
        const res = await ctx.post("/api/public/contact", {
          data: {},
          headers: { "X-Forwarded-For": ip },
        });
        if (res.status() === 429) {
          const body = await res.json();
          expect(body).toHaveProperty("error");
          hitLimit = true;
          break;
        }
      }
      expect(hitLimit).toBe(true);
    } finally {
      await ctx.dispose();
    }
  });
});
