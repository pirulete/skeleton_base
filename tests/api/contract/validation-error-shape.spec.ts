/**
 * API: shape del 400 de validación Zod (2026-11-11-zod-v4-migration, AC5/AC10).
 *
 * Tras el bump a zod 4.6.7 el envelope `{ error: string, details: Issue[] }` es
 * el mismo, pero cambió el contenido de cada issue (D3: `details` es polimórfico
 * y NO se documenta en el spec). Este test fija SOLO el shape estable:
 *   status 400 · error string · details array no vacío · cada issue con
 *   `code: string` · `path: array` · `message: string`.
 *
 * Cero asserts de texto de mensaje ni de valor de `code` (D4: no garantizados).
 * Cubre 3 orígenes distintos de 400: body de auth (sin sesión), query de admin
 * (sesión SUPER_ADMIN, SQL real) y params de ruta (uuid inválido).
 * @group api
 */
import { test, expect, type APIRequestContext } from "@playwright/test";
import {
  BASE_URL,
  createAuthedContext,
  createUser,
  deleteUserByEmail,
  serverUp,
  uuid,
} from "../admin/marketing/helpers";

const HAS_DB = Boolean(process.env.DATABASE_URL);
const SUPER_EMAIL = `contract-shape-admin-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";

/** Asserts shape-only sobre el envelope de error de validación. */
function expectValidationEnvelope(body: unknown) {
  const payload = body as { error?: unknown; details?: unknown };
  expect(typeof payload.error).toBe("string");
  expect(Array.isArray(payload.details)).toBe(true);
  const details = payload.details as Array<Record<string, unknown>>;
  expect(details.length).toBeGreaterThan(0);
  for (const issue of details) {
    expect(typeof issue.code).toBe("string");
    expect(Array.isArray(issue.path)).toBe(true);
    expect(typeof issue.message).toBe("string");
    // v4: `unionErrors` → `errors`; `input` nunca se filtra.
    expect(issue).not.toHaveProperty("unionErrors");
    expect(issue).not.toHaveProperty("input");
  }
}

test.describe("400 de validación — shape estable con zod v4", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("POST /api/auth/signin con body inválido", async ({ request }) => {
    const res = await request.post("/api/auth/signin", {
      data: { email: "no-es-email", password: "" },
    });
    expect(res.status()).toBe(400);
    expectValidationEnvelope(await res.json());
  });

  test.describe("endpoints admin (sesión SUPER_ADMIN, SQL real)", () => {
    let ctx: APIRequestContext;

    test.beforeAll(async () => {
      if (!HAS_DB) return;
      await createUser({ role: "SUPER_ADMIN", email: SUPER_EMAIL, password: PASSWORD });
      ctx = await createAuthedContext(SUPER_EMAIL, PASSWORD);
    });

    test.afterAll(async () => {
      await ctx?.dispose();
      if (HAS_DB) await deleteUserByEmail(SUPER_EMAIL);
    });

    test("GET /api/admin/users con limit no numérico", async () => {
      if (!HAS_DB) test.skip(true, "Requiere DATABASE_URL (sesión SUPER_ADMIN)");
      const res = await ctx.get("/api/admin/users?limit=abc");
      expect(res.status()).toBe(400);
      expectValidationEnvelope(await res.json());
    });

    test("POST /api/admin/evaluations/[id]/publish con uuid inválido", async () => {
      if (!HAS_DB) test.skip(true, "Requiere DATABASE_URL (sesión SUPER_ADMIN)");
      // El 400 viene de `rubricIdParamsSchema` (params), no de un body.
      const res = await ctx.post("/api/admin/evaluations/no-es-uuid/publish");
      expect(res.status()).toBe(400);
      expectValidationEnvelope(await res.json());
    });

    test("uuid válido inexistente → 404, no 400 (la frontera del contrato)", async () => {
      if (!HAS_DB) test.skip(true, "Requiere DATABASE_URL (sesión SUPER_ADMIN)");
      const res = await ctx.post(`/api/admin/evaluations/${await uuid()}/publish`);
      expect(res.status()).toBe(404);
    });
  });
});
