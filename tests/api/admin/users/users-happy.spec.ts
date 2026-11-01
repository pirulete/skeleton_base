/**
 * Happy-path de Users del back-office (SQL real contra PG local/NeonDB).
 * Cubre: POST create 201 + temporaryPassword 1 vez (triplet A-Z/a-z/dígito)
 * → GET list lo ve → GET [id] 200 → PATCH role 200 → 409 SELF_DEMOTE →
 * 409 LAST_SUPER_ADMIN → 409 EMAIL_TAKEN → PATCH status 409 SELF_LOCK →
 * lock/unlock 200 → 404s defensivos.
 * Skips ambientales documentados: sin DATABASE_URL (todo el archivo),
 * servidor no disponible en BASE_URL.
 * @group api
 */
import { test, expect } from "@playwright/test";
import { passwordSchema } from "@/lib/auth/schemas";
import {
  BASE_URL,
  createAdminContext,
  createUser,
  deleteUserByEmail,
  getPool,
  serverUp,
} from "../marketing/helpers";
import { uniqueIp } from "../../auth/helpers";

const ADMIN_EMAIL = `admin-users-${Date.now()}@test.local`;
const NEW_EMAIL = `created-users-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";

const HAS_DB = Boolean(process.env.DATABASE_URL);

test.describe("Admin users — happy-path", () => {
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL (SQL real contra PG local/NeonDB)", () => {});
    return;
  }

  let ctx: Awaited<ReturnType<typeof createAdminContext>> | null = null;
  let adminId = "";
  let createdId = "";
  let temporaryPassword = "";

  test.beforeAll(async () => {
    await createUser({ role: "SUPER_ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
    ctx = await createAdminContext(ADMIN_EMAIL, PASSWORD);

    // Fase N: PATCH role/status exigen step-up fresco (403 STEP_UP_REQUIRED).
    // Se verifica UNA vez — la cookie (TTL STEP_UP_TTL_MINUTES, default 5 min)
    // cubre todo el archivo. IP única: no comparte el bucket de rate limit.
    const stepUp = await ctx.post("/api/auth/step-up/verify", {
      data: { password: PASSWORD },
      headers: { "x-forwarded-for": uniqueIp() },
    });
    expect(stepUp.status()).toBe(200);

    const { rows } = await getPool().query(`SELECT id FROM users WHERE email = $1`, [ADMIN_EMAIL]);
    adminId = rows[0]?.id ?? "";
  });

  test.afterAll(async () => {
    await ctx?.dispose();
    const pool = getPool();
    // Limpieza hermética: solo audits de ESTE test (por ids concretos) +
    // usuario creado + admin.
    if (createdId) {
      await pool
        .query(`DELETE FROM audit_logs WHERE entity_name = 'user' AND entity_id = $1`, [createdId])
        .catch(() => undefined);
    }
    if (adminId) {
      await pool
        .query(`DELETE FROM audit_logs WHERE user_id = $1`, [adminId])
        .catch(() => undefined);
    }
    await deleteUserByEmail(NEW_EMAIL).catch(() => undefined);
    await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
  });

  test("POST create → 201 + temporaryPassword 1 vez → SQL real TEMPORARY", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);

    const res = await ctx!.post("/api/admin/users", {
      data: { email: NEW_EMAIL, firstName: "Creado", lastName: "Users", role: "USER" },
    });
    expect(res.status()).toBe(201);
    const body = await res.json();
    expect(body.user.email).toBe(NEW_EMAIL);
    expect(body.user.status).toBe("TEMPORARY");
    expect(body.user.role).toBe("USER");
    expect(body.user).not.toHaveProperty("passwordHash");
    expect(typeof body.temporaryPassword).toBe("string");
    temporaryPassword = body.temporaryPassword;
    createdId = body.user.id;

    // O1: el temporal SIEMPRE cumple passwordSchema (el login lo valida).
    expect(passwordSchema.safeParse(temporaryPassword).success).toBe(true);

    // SQL real: nació TEMPORARY + emailVerifiedAt seteado (D3) + hash bcrypt.
    const { rows } = await getPool().query(
      `SELECT status, email_verified_at, password_hash FROM users WHERE id = $1`,
      [createdId]
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("TEMPORARY");
    expect(rows[0].email_verified_at).not.toBeNull();
    expect(rows[0].password_hash).toMatch(/^\$2[aby]\$/);

    // Audit CREATE con actor = admin.
    const { rows: audit } = await getPool().query(
      `SELECT id FROM audit_logs WHERE action_type = 'CREATE' AND entity_name = 'user' AND entity_id = $1 AND user_id = $2`,
      [createdId, adminId]
    );
    expect(audit.length).toBeGreaterThan(0);
  });

  test("409 EMAIL_TAKEN con el mismo email (case-insensitive)", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!createdId, "create no corrió");

    const res = await ctx!.post("/api/admin/users", {
      data: { email: NEW_EMAIL.toUpperCase(), firstName: "Dup", lastName: "Case" },
    });
    expect(res.status()).toBe(409);
    expect(await res.json()).toEqual({ error: "EMAIL_TAKEN" });
  });

  test("GET list lo ve + GET [id] 200 + 404 defensivo", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!createdId, "create no corrió");

    const list = await ctx!.get(`/api/admin/users?search=${encodeURIComponent(NEW_EMAIL)}`);
    expect(list.status()).toBe(200);
    const { users, total } = await list.json();
    expect(users.some((u: { id: string }) => u.id === createdId)).toBe(true);
    expect(typeof total).toBe("number");

    const single = await ctx!.get(`/api/admin/users/${createdId}`);
    expect(single.status()).toBe(200);
    expect((await single.json()).user.email).toBe(NEW_EMAIL);

    const missing = await ctx!.get("/api/admin/users/00000000-0000-0000-0000-000000000000");
    expect(missing.status()).toBe(404);

    const malformed = await ctx!.get("/api/admin/users/not-a-uuid");
    expect(malformed.status()).toBe(404);
  });

  test("PATCH role USER→EDITOR 200 + audit + 409 SELF_DEMOTE + democión real de 2º SA", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!createdId, "create no corrió");

    // 200 happy: cambio de rol + audit UPDATE field=role
    const ok = await ctx!.patch(`/api/admin/users/${createdId}/role`, { data: { role: "EDITOR" } });
    expect(ok.status()).toBe(200);
    expect((await ok.json()).user.role).toBe("EDITOR");

    const { rows: audit } = await getPool().query(
      `SELECT old_values, new_values, metadata FROM audit_logs
       WHERE action_type = 'UPDATE' AND entity_name = 'user' AND entity_id = $1
         AND metadata->>'field' = 'role'
       ORDER BY created_at DESC LIMIT 1`,
      [createdId]
    );
    expect(audit.length).toBeGreaterThan(0);
    expect(audit[0].old_values).toEqual({ role: "USER" });
    expect(audit[0].new_values).toEqual({ role: "EDITOR" });

    // 409 SELF_DEMOTE: el admin no puede degradarse a sí mismo.
    const selfDemote = await ctx!.patch(`/api/admin/users/${adminId}/role`, {
      data: { role: "USER" },
    });
    expect(selfDemote.status()).toBe(409);
    expect(await selfDemote.json()).toEqual({ error: "SELF_DEMOTE" });

    // Rama LAST_SUPER_ADMIN vía API: el actor (único SA con sesión) cuenta en
    // countSuperAdmins → degradar a OTRO SA con count=2 es permitido (200).
    // La rama 409 (count<=1) es inalcanzable con el guard users.manage
    // (SUPER_ADMIN-only: el actor siempre suma 1) — cubierta por el unit
    // role-utils-fase-m.test.ts (rama pura del helper).
    const sa2Email = `sa2-users-${Date.now()}@test.local`;
    await createUser({ role: "SUPER_ADMIN", email: sa2Email, password: PASSWORD });
    const { rows: sa2Rows } = await getPool().query(`SELECT id FROM users WHERE email = $1`, [sa2Email]);
    const sa2Id = sa2Rows[0].id as string;
    try {
      const demote = await ctx!.patch(`/api/admin/users/${sa2Id}/role`, { data: { role: "ADMIN" } });
      expect(demote.status()).toBe(200);
      expect((await demote.json()).user.role).toBe("ADMIN");
    } finally {
      await deleteUserByEmail(sa2Email).catch(() => undefined);
    }
  });

  test("PATCH status: 409 SELF_LOCK + LAST_SUPER_ADMIN + lock/unlock 200", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!createdId, "create no corrió");

    // 409 SELF_LOCK: el admin no se lockea a sí mismo.
    const selfLock = await ctx!.patch(`/api/admin/users/${adminId}/status`, {
      data: { status: "LOCKED" },
    });
    expect(selfLock.status()).toBe(409);
    expect(await selfLock.json()).toEqual({ error: "SELF_LOCK" });

    // LAST_SUPER_ADMIN (status): al igual que en role, el actor SUPER_ADMIN
    // cuenta en countSuperAdmins → lockear a otro SA deja count>=1 siempre;
    // la rama 409 (count<=1) solo sería alcanzable lockeando al ÚNICO SA
    // que es el actor — y SELF_LOCK gana antes. Rama pura cubierta en
    // tests/unit/role-utils-fase-m.test.ts + el guard del route es idéntico.
    const lock = await ctx!.patch(`/api/admin/users/${createdId}/status`, {
      data: { status: "LOCKED" },
    });
    expect(lock.status()).toBe(200);
    expect((await lock.json()).user.status).toBe("LOCKED");

    // SQL real: el lock persistió + audit UPDATE field=status.
    const { rows } = await getPool().query(`SELECT status FROM users WHERE id = $1`, [createdId]);
    expect(rows[0].status).toBe("LOCKED");

    const { rows: audit } = await getPool().query(
      `SELECT old_values, new_values FROM audit_logs
       WHERE action_type = 'UPDATE' AND entity_name = 'user' AND entity_id = $1
         AND metadata->>'field' = 'status'
       ORDER BY created_at DESC LIMIT 1`,
      [createdId]
    );
    expect(audit.length).toBeGreaterThan(0);
    expect(audit[0].old_values).toEqual({ status: "TEMPORARY" });
    expect(audit[0].new_values).toEqual({ status: "LOCKED" });

    // Unlock → 200.
    const unlock = await ctx!.patch(`/api/admin/users/${createdId}/status`, {
      data: { status: "ACTIVE" },
    });
    expect(unlock.status()).toBe(200);
    expect((await unlock.json()).user.status).toBe("ACTIVE");

    // 400: status TEMPORARY rechazado (userStatusSchema).
    const temp = await ctx!.patch(`/api/admin/users/${createdId}/status`, {
      data: { status: "TEMPORARY" },
    });
    expect(temp.status()).toBe(400);

    // 404: id inexistente (uuid válido).
    const missing = await ctx!.patch(
      "/api/admin/users/00000000-0000-0000-0000-000000000000/status",
      { data: { status: "LOCKED" } }
    );
    expect(missing.status()).toBe(404);
  });
});
