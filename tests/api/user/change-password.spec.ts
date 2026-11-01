/**
 * API tests de POST /api/user/change-password (guard + happy, Fase M §2.7).
 * Guard: 401 sin sesión; 403 LOCKED; 403 TEMPORARY sin claim (sin verificar).
 * Happy SQL real: TEMPORARY+verificado (claim activo) → change → status
 * ACTIVE verificado en DB + audit CHANGE_PASSWORD; 400 password incorrecta;
 * 400 mismatch (confirm != new).
 * Skips ambientales: sin DATABASE_URL, sin servidor.
 * @group api
 */
import { test, expect } from "@playwright/test";
import bcrypt from "bcryptjs";
import {
  BASE_URL,
  createAuthedContext,
  createUser,
  deleteUserByEmail,
  getPool,
  serverUp,
} from "../admin/marketing/helpers";

const ACTIVE_EMAIL = `cp-active-${Date.now()}@test.local`;
const LOCKED_EMAIL = `cp-locked-${Date.now()}@test.local`;
const UNVERIFIED_EMAIL = `cp-unverified-${Date.now()}@test.local`;
const TEMP_EMAIL = `cp-temp-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";
const NEW_PASSWORD = "NuevaPass456!";

const HAS_DB = Boolean(process.env.DATABASE_URL);

/** Inserta usuario TEMPORARY con emailVerifiedAt (claim mustChange activo). */
async function insertTemporaryVerified(email: string, password: string): Promise<string> {
  const hash = await bcrypt.hash(password, 10);
  const { rows } = await getPool().query<{ id: string }>(
    `INSERT INTO users (id, email, first_name, last_name, password_hash, status, email_verified_at, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, 'Temp', 'Verified', $2, 'TEMPORARY', now(), now(), now())
     RETURNING id`,
    [email.toLowerCase(), hash]
  );
  return rows[0].id;
}

test.describe("POST /api/user/change-password — guard", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("401 sin sesión", async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/user/change-password`, {
      data: { currentPassword: "a", newPassword: "b", confirmPassword: "b" },
    });
    expect(res.status()).toBe(401);
  });

  test.describe("con DB — 403 LOCKED y 403 TEMPORARY sin claim", () => {
    if (!HAS_DB) {
      test.skip("Requiere DATABASE_URL (SQL real)", () => {});
      return;
    }

    test("403 LOCKED (sesión creada antes del lock — D9)", async () => {
      // Sesión viva creada con usuario ACTIVE; luego se lockea vía SQL →
      // el jwt refresh lee status de DB → validatePasswordChange → 403.
      await createUser({ role: "USER", email: LOCKED_EMAIL, password: PASSWORD });
      const ctx = await createAuthedContext(LOCKED_EMAIL, PASSWORD);
      try {
        await getPool().query(`UPDATE users SET status = 'LOCKED' WHERE email = $1`, [LOCKED_EMAIL]);
        const res = await ctx.post("/api/user/change-password", {
          data: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD },
        });
        expect(res.status()).toBe(403);
      } finally {
        await ctx.dispose();
        await deleteUserByEmail(LOCKED_EMAIL).catch(() => undefined);
      }
    });

    test("403 TEMPORARY sin claim (sin emailVerifiedAt — su flujo es verify-email)", async () => {
      // TEMPORARY sin email_verified_at → mustChange=false → 403.
      const hash = await bcrypt.hash(PASSWORD, 10);
      await getPool().query(
        `INSERT INTO users (id, email, first_name, last_name, password_hash, status, created_at, updated_at)
         VALUES (gen_random_uuid(), $1, 'Sin', 'Verificar', $2, 'TEMPORARY', now(), now())`,
        [UNVERIFIED_EMAIL.toLowerCase(), hash]
      );
      const ctx = await createAuthedContext(UNVERIFIED_EMAIL, PASSWORD);
      try {
        const res = await ctx.post("/api/user/change-password", {
          data: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD },
        });
        expect(res.status()).toBe(403);
      } finally {
        await ctx.dispose();
        await deleteUserByEmail(UNVERIFIED_EMAIL).catch(() => undefined);
      }
    });
  });
});

test.describe("POST /api/user/change-password — happy SQL real", () => {
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL (SQL real)", () => {});
    return;
  }

  let tempId = "";
  let ctx: Awaited<ReturnType<typeof createAuthedContext>> | null = null;

  test.beforeAll(async () => {
    tempId = await insertTemporaryVerified(TEMP_EMAIL, PASSWORD);
    ctx = await createAuthedContext(TEMP_EMAIL, PASSWORD);
  });

  test.afterAll(async () => {
    await ctx?.dispose();
    if (tempId) {
      await getPool()
        .query(`DELETE FROM audit_logs WHERE entity_name = 'user' AND entity_id = $1`, [tempId])
        .catch(() => undefined);
    }
    await deleteUserByEmail(TEMP_EMAIL).catch(() => undefined);
  });

  test("400 password incorrecta → PASSWORD_INCORRECT (sin filtro bcrypt)", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);

    const res = await ctx!.post("/api/user/change-password", {
      data: {
        currentPassword: "WrongPass999!",
        newPassword: NEW_PASSWORD,
        confirmPassword: NEW_PASSWORD,
      },
    });
    expect(res.status()).toBe(400);
    expect(await res.json()).toEqual({ error: "PASSWORD_INCORRECT" });
  });

  test("400 mismatch (confirm != new) — Zod refine", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);

    const res = await ctx!.post("/api/user/change-password", {
      data: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, confirmPassword: "Otra456!" },
    });
    expect(res.status()).toBe(400);
    expect(await res.json()).toHaveProperty("error", "Datos inválidos");
  });

  test("400 nueva = actual (Zod refine)", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);

    const res = await ctx!.post("/api/user/change-password", {
      data: { currentPassword: PASSWORD, newPassword: PASSWORD, confirmPassword: PASSWORD },
    });
    expect(res.status()).toBe(400);
  });

  test("HAPPY: TEMPORARY+verificado → change → 200 + status ACTIVE en DB + audit", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);

    // Estado previo verificado (D3: TEMPORARY + emailVerifiedAt).
    const before = await getPool().query(`SELECT status FROM users WHERE id = $1`, [tempId]);
    expect(before.rows[0].status).toBe("TEMPORARY");

    const res = await ctx!.post("/api/user/change-password", {
      data: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD },
    });
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ ok: true });

    // D2: el cambio setea status→ACTIVE (reset de la derivación mustChange).
    const after = await getPool().query(`SELECT status, password_hash FROM users WHERE id = $1`, [tempId]);
    expect(after.rows[0].status).toBe("ACTIVE");
    // El hash cambió y valida contra la nueva contraseña.
    expect(await bcrypt.compare(NEW_PASSWORD, after.rows[0].password_hash)).toBe(true);
    expect(await bcrypt.compare(PASSWORD, after.rows[0].password_hash)).toBe(false);

    // Audit CHANGE_PASSWORD con el actor = usuario.
    const { rows: audit } = await getPool().query(
      `SELECT id FROM audit_logs WHERE action_type = 'CHANGE_PASSWORD' AND entity_name = 'user' AND entity_id = $1`,
      [tempId]
    );
    expect(audit.length).toBeGreaterThan(0);

    // La sesión ya no tiene el claim (jwt refresh): ACTIVE ahora.
    const session = await ctx!.get("/api/auth/session");
    expect(session.status()).toBe(200);
    const body = await session.json();
    expect(body?.user?.status).toBe("ACTIVE");
    expect(body?.user?.mustChange).toBe(false);
  });
});
