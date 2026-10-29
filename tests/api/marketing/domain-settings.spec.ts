/**
 * Domain settings — API test (AC5): PATCH /api/admin/marketing/settings
 * persiste las 3 keys (contact_email, gtm_id, maintenance_mode) con SQL real
 * + audit_logs por key + 400 email malformado + 401 sin sesión + regresión O1
 * (contact_email "" del form admin → 200).
 * Skips ambientales documentados (convención fases previas):
 *  - sin DATABASE_URL → todo el archivo (SQL real contra NeonDB);
 *  - servidor no disponible en BASE_URL → por test.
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
} from "../admin/marketing/helpers";

const ADMIN_EMAIL = `admin-domain-${Date.now()}@test.local`;
const ADMIN_PASSWORD = "TestPass123!";
const KEYS = ["contact_email", "gtm_id", "maintenance_mode"] as const;
const HAS_DB = Boolean(process.env.DATABASE_URL);

test.describe("Domain settings — PATCH /api/admin/marketing/settings (AC5)", () => {
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL (SQL real contra NeonDB)", () => {});
    return;
  }

  let ctx: Awaited<ReturnType<typeof createAdminContext>> | null = null;

  test.beforeAll(async () => {
    await createUser({ role: "ADMIN", email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    ctx = await createAdminContext(ADMIN_EMAIL, ADMIN_PASSWORD);
  });

  test.afterAll(async () => {
    await ctx?.dispose();
    // Limpieza hermética: las 3 keys no deben persistirse.
    await getPool()
      .query(`DELETE FROM marketing_settings WHERE key = ANY($1)`, [KEYS as unknown as string[]])
      .catch(() => undefined);
    await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
  });

  test("401 sin sesión sobre PATCH", async ({ request }) => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);

    const res = await request.patch(`${BASE_URL}/api/admin/marketing/settings`, {
      data: { settings: { gtm_id: "GTM-NOAUTH" } },
    });
    expect(res.status()).toBe(401);
  });

  test("400 con email malformado; 200 con contact_email vacío (regresión O1)", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);

    const bad = await ctx!.patch("/api/admin/marketing/settings", {
      data: { settings: { contact_email: "no-es-email" } },
    });
    expect(bad.status()).toBe(400);

    // O1: el form admin envía strings vacíos → no debe 400ar.
    const empty = await ctx!.patch("/api/admin/marketing/settings", {
      data: { settings: { contact_email: "", gtm_id: "", maintenance_mode: false } },
    });
    expect(empty.status()).toBe(200);
  });

  test("happy-path SQL real: 3 keys → 200 + fila + audit por key", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);

    const payload = {
      contact_email: "dominio@test.dev",
      gtm_id: "GTM-TEST123",
      maintenance_mode: true,
    };
    const res = await ctx!.patch("/api/admin/marketing/settings", {
      data: { settings: payload },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.settings).toMatchObject(payload);

    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT key, value FROM marketing_settings WHERE key = ANY($1)`,
      [KEYS as unknown as string[]]
    );
    expect(rows).toHaveLength(3);
    const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    expect(map.contact_email).toBe("dominio@test.dev");
    expect(map.gtm_id).toBe("GTM-TEST123");
    expect(map.maintenance_mode).toBe(true);

    // Audit UPDATE por key (marketing_setting)
    const { rows: auditRows } = await pool.query(
      `SELECT entity_id, action_type FROM audit_logs
       WHERE entity_name = 'marketing_setting' AND entity_id = ANY($1)
       ORDER BY created_at DESC`,
      [KEYS as unknown as string[]]
    );
    expect(auditRows.length).toBeGreaterThanOrEqual(3);
    expect(auditRows.every((r) => r.action_type === "UPDATE")).toBe(true);
  });
});
