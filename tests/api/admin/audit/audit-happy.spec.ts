/**
 * Happy-path del visor de auditoría (SQL real contra PG local/NeonDB).
 * Genera eventos reales vía POST /api/admin/users (audit CREATE con actor)
 * y verifica los filtros actor/action/from/to sobre audit_logs reales.
 * Skips ambientales documentados: sin DATABASE_URL, sin servidor.
 * @group api
 */
import { test, expect } from "@playwright/test";
import {
  BASE_URL,
  createAdminContext,
  createUser,
  deleteUserByEmail,
  getPool,
  serverUp,
} from "../marketing/helpers";
import {
  AUDIT_CATEGORY_IDS,
  GENERIC_ACTIONS,
  getCategorySet,
  type AuditCategoryId,
} from "@/lib/audit/audit-categories";

const ADMIN_EMAIL = `admin-audit-${Date.now()}@test.local`;
const TARGET_EMAIL = `audit-target-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";

const HAS_DB = Boolean(process.env.DATABASE_URL);

test.describe("Admin audit — happy-path con filtros", () => {
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL (SQL real contra PG local/NeonDB)", () => {});
    return;
  }

  let ctx: Awaited<ReturnType<typeof createAdminContext>> | null = null;
  let adminId = "";
  let targetId = "";

  test.beforeAll(async () => {
    await createUser({ role: "SUPER_ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
    ctx = await createAdminContext(ADMIN_EMAIL, PASSWORD);
    const { rows } = await getPool().query(`SELECT id FROM users WHERE email = $1`, [ADMIN_EMAIL]);
    adminId = rows[0]?.id ?? "";

    // Genera un evento REAL de auditoría (CREATE user con actor).
    const res = await ctx.post("/api/admin/users", {
      data: { email: TARGET_EMAIL, firstName: "Audit", lastName: "Target" },
    });
    if (res.status() === 201) {
      targetId = (await res.json()).user.id as string;
    }
  });

  test.afterAll(async () => {
    await ctx?.dispose();
    const pool = getPool();
    if (targetId) {
      await pool
        .query(`DELETE FROM audit_logs WHERE entity_name = 'user' AND entity_id = $1`, [targetId])
        .catch(() => undefined);
    }
    if (adminId) {
      await pool
        .query(`DELETE FROM audit_logs WHERE user_id = $1`, [adminId])
        .catch(() => undefined);
    }
    await deleteUserByEmail(TARGET_EMAIL).catch(() => undefined);
    await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
  });

  test("GET 200 {logs,total} + logs reales con actorEmail (join O4)", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!targetId, "create de auditoría no corrió");

    const res = await ctx!.get("/api/admin/audit?limit=100");
    expect(res.status()).toBe(200);
    const { logs, total } = await res.json();
    expect(Array.isArray(logs)).toBe(true);
    expect(typeof total).toBe("number");

    const createLog = logs.find(
      (l: { action: string; entityId: string }) =>
        l.action === "CREATE" && l.entityId === targetId
    );
    expect(createLog).toBeTruthy();
    expect(createLog.actorId).toBe(adminId);
    // Join aditivo O4: el email del actor viene en la respuesta.
    expect(createLog.actorEmail).toBe(ADMIN_EMAIL);
  });

  test("Filtros action/actorId/from/to sobre logs reales", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!targetId, "create de auditoría no corrió");

    // action exacto
    const byAction = await ctx!.get("/api/admin/audit?action=CREATE&limit=100");
    expect(byAction.status()).toBe(200);
    const actionBody = await byAction.json();
    expect(actionBody.logs.length).toBeGreaterThan(0);
    expect(actionBody.logs.every((l: { action: string }) => l.action === "CREATE")).toBe(true);

    // actorId (uuid)
    const byActor = await ctx!.get(`/api/admin/audit?actorId=${adminId}&limit=100`);
    expect(byActor.status()).toBe(200);
    const actorBody = await byActor.json();
    expect(actorBody.logs.every((l: { actorId: string }) => l.actorId === adminId)).toBe(true);

    // from/to: rango que cubre "ahora" → al menos 1 log; rango del futuro → 0
    const now = new Date();
    const from = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
    const to = new Date(now.getTime() + 60 * 60 * 1000).toISOString();
    const byRange = await ctx!.get(`/api/admin/audit?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&limit=100`);
    expect(byRange.status()).toBe(200);
    expect((await byRange.json()).logs.length).toBeGreaterThan(0);

    const futureFrom = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
    const byFuture = await ctx!.get(`/api/admin/audit?from=${encodeURIComponent(futureFrom)}`);
    expect(byFuture.status()).toBe(200);
    expect((await byFuture.json()).logs).toHaveLength(0);
  });

  test("400 query inválida (uuid malformado + fecha inválida, Zod)", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);

    const badUuid = await ctx!.get("/api/admin/audit?actorId=not-a-uuid");
    expect(badUuid.status()).toBe(400);

    const badDate = await ctx!.get(`/api/admin/audit?from=${encodeURIComponent("no-fecha")}`);
    expect(badDate.status()).toBe(400);

    const badLimit = await ctx!.get("/api/admin/audit?limit=999");
    expect(badLimit.status()).toBe(400);
  });

/** ¿El log cae en la categoría? (misma semántica que el query builder). */
function matchesCategory(
  log: { action: string; entityName: string },
  id: AuditCategoryId
): boolean {
  const set = getCategorySet(id);
  if (set.actions.includes(log.action)) return true;
  return (
    (GENERIC_ACTIONS as readonly string[]).includes(log.action) &&
    set.entities.includes(log.entityName)
  );
}

  test("Fase 4: category (incl. other) y targetUserId sobre logs reales", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!targetId, "create de auditoría no corrió");

    // 1) category=users → SOLO logs de la categoría (genérico CREATE sobre user)
    const byCat = await ctx!.get("/api/admin/audit?category=users&limit=100");
    expect(byCat.status()).toBe(200);
    const catBody = await byCat.json();
    expect(catBody.logs.length).toBeGreaterThan(0);
    expect(
      catBody.logs.every((l: { action: string; entityName: string }) =>
        matchesCategory(l, "users")
      )
    ).toBe(true);
    // El CREATE user real del beforeAll entra por la rama genérica.
    expect(
      catBody.logs.some(
        (l: { action: string; entityName: string }) =>
          l.action === "CREATE" && l.entityName === "user"
      )
    ).toBe(true);

    // 2) category=other → negación: nada de lo que cubren las demás categorías
    const byOther = await ctx!.get("/api/admin/audit?category=other&limit=100");
    expect(byOther.status()).toBe(200);
    const otherBody = await byOther.json();
    expect(
      otherBody.logs.every((l: { action: string; entityName: string }) =>
        AUDIT_CATEGORY_IDS.filter((id) => id !== "other").every(
          (id) => !matchesCategory(l, id)
        )
      )
    ).toBe(true);

    // 3) targetUserId → lo encuentra por entity_id (el usuario creado arriba)
    const byTarget = await ctx!.get(`/api/admin/audit?targetUserId=${targetId}&limit=100`);
    expect(byTarget.status()).toBe(200);
    const targetBody = await byTarget.json();
    expect(targetBody.logs.length).toBeGreaterThan(0);
    expect(
      targetBody.logs.every(
        (l: { entityId: string; metadata: { targetUserId?: string } | null }) =>
          l.entityId === targetId || l.metadata?.targetUserId === targetId
      )
    ).toBe(true);

    // 4) uuid malformado y categoría fuera de la taxonomía → 400 Zod
    expect((await ctx!.get("/api/admin/audit?targetUserId=no-uuid")).status()).toBe(400);
    expect((await ctx!.get("/api/admin/audit?category=nada")).status()).toBe(400);
  });
});
