/**
 * Happy-path de logout con SQL real (deuda A11, Fase L).
 * Sign-in vía Auth.js (csrf + callback) → sesión row en DB → POST logout
 * → 200 + sesión borrada + audit LOGOUT (SQL real).
 * Skip graceful sin DATABASE_URL o sin servidor.
 * @group api
 */
import { test, expect } from "@playwright/test";
import { request as pwRequest } from "@playwright/test";
import { BASE_URL, HAS_DB, cleanupTestUser, getPool, insertUser, serverUp } from "./helpers";
import { createAuthedContext } from "../admin/marketing/helpers";

const EMAIL = `logout-happy-${Date.now()}@test.local`;
const PASSWORD = "HappyPass123!";

test.describe("POST /api/auth/logout — happy-path con SQL real", () => {
  test.skip(!HAS_DB, "Requiere DATABASE_URL (SQL real contra PG local/NeonDB)");

  let userId: string | undefined;

  test.beforeAll(async () => {
    userId = await insertUser({ email: EMAIL, password: PASSWORD, status: "ACTIVE" });
  });

  test.afterAll(async () => {
    if (!HAS_DB) return;
    await getPool().query(`DELETE FROM audit_logs WHERE action_type = 'LOGOUT' AND entity_id = $1`, [userId]).catch(() => undefined);
    await cleanupTestUser(EMAIL, userId);
  });

  test("logout → 200 + sesión DB borrada + audit LOGOUT", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);

    // Sign-in real → fila de sesión en DB (DB-gate del jwt callback).
    const ctx = await createAuthedContext(EMAIL, PASSWORD);
    try {
      const sessionsBefore = await getPool().query(
        `SELECT count(*)::int AS n FROM sessions WHERE user_id = $1`,
        [userId]
      );
      expect(sessionsBefore.rows[0].n).toBeGreaterThan(0);

      const res = await ctx.post("/api/auth/logout");
      expect(res.status()).toBe(200);
      expect(await res.json()).toEqual({
        success: true,
        message: "Sesión cerrada exitosamente",
      });

      // La sesión activa (token de este context) fue borrada de DB.
      // Otras sesiones previas del mismo usuario podrían existir; borramos
      // solo las que este test creó: insertUser no crea sesiones, así que
      // la única es la de este signIn.
      const sessionsAfter = await getPool().query(
        `SELECT count(*)::int AS n FROM sessions WHERE user_id = $1`,
        [userId]
      );
      expect(sessionsAfter.rows[0].n).toBe(0);

      const audit = await getPool().query(
        `SELECT id FROM audit_logs WHERE action_type = 'LOGOUT' AND entity_id = $1`,
        [userId]
      );
      expect(audit.rows.length).toBeGreaterThan(0);
    } finally {
      await ctx.dispose();
    }
  });

  test("200 idempotente sin sesión (no había sesión activa)", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);

    const anon = await pwRequest.newContext({ baseURL: BASE_URL });
    try {
      const res = await anon.post("/api/auth/logout");
      expect(res.status()).toBe(200);
      expect(await res.json()).toEqual({
        success: true,
        message: "No había sesión activa",
      });
    } finally {
      await anon.dispose();
    }
  });
});
