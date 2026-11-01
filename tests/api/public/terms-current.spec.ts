/**
 * GET /api/public/terms/current (Fase N, §1.3, D11): sin auth → 200 con
 * `{ version }`; sin versión vigente (o DB caída) ⇒ `{ version: null }`,
 * nunca 500. Cache-Control: public, s-maxage=300.
 * @group api
 */
import { test, expect } from "@playwright/test";
import { BASE_URL, serverUp } from "../auth/helpers";

test.describe("Public terms current", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("sin auth → 200 con shape { version } y cache público", async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/public/terms/current`);
    expect(res.status()).toBe(200);
    expect(res.headers()["cache-control"]).toContain("s-maxage=300");

    const body = await res.json();
    expect(body).toHaveProperty("version");
    if (body.version !== null) {
      // Versión vigente publicada en la DB bajo prueba: shape del contrato §1.3.
      expect(typeof body.version.id).toBe("string");
      expect(typeof body.version.versionNumber).toBe("number");
      expect(typeof body.version.title).toBe("string");
      expect(typeof body.version.content).toBe("string");
    } else {
      expect(body.version).toBeNull();
    }
  });
});
