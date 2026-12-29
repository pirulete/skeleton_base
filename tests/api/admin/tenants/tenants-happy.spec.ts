/**
 * Happy-path de Tenants (SQL real contra NeonDB) — Fase Q.
 * Cubre: POST registro → fila en public.tenants → GET listado → 409 duplicado
 * → PATCH status SUSPENDED/ACTIVE + name → audit_logs CREATE/UPDATE →
 * resolve (cookie firmada + anti-oráculo 404 idéntico) → DELETE limpia cookie.
 * Skips ambientales (convención del repo):
 *  - sin DATABASE_URL → todo el archivo (SQL real);
 *  - servidor no disponible en BASE_URL;
 *  - migración 0010 sin apply (tabla tenants ausente en information_schema).
 * @group api
 */
import { test, expect } from "@playwright/test";
import {
  BASE_URL,
  createAuthedContext,
  createUser,
  deleteUserByEmail,
  getPool,
  serverUp,
  tenantsTableReady,
} from "../marketing/helpers";

const SUPER_EMAIL = `super-tenants-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";
/** Prefijo hermético: todas las filas creadas por este archivo se borran en afterAll. */
const SLUG = `qten_${Date.now().toString(36)}`;
const MISSING_ID = "00000000-0000-0000-0000-000000000000";

const HAS_DB = Boolean(process.env.DATABASE_URL);

test.describe("Admin tenants — happy-path", () => {
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL (SQL real contra NeonDB)", () => {});
    return;
  }

  let tableReady = false;
  let ctx: Awaited<ReturnType<typeof createAuthedContext>> | null = null;
  let superId = "";
  let tenantId = "";

  test.beforeAll(async () => {
    tableReady = await tenantsTableReady();
    if (!tableReady) return;

    await createUser({ role: "SUPER_ADMIN", email: SUPER_EMAIL, password: PASSWORD });
    ctx = await createAuthedContext(SUPER_EMAIL, PASSWORD);
    const { rows } = await getPool().query(`SELECT id FROM users WHERE email = $1`, [
      SUPER_EMAIL,
    ]);
    superId = rows[0]?.id ?? "";
  });

  test.afterAll(async () => {
    await ctx?.dispose();
    if (tableReady) {
      const pool = getPool();
      await pool.query(`DELETE FROM tenants WHERE slug LIKE $1`, [`${SLUG}%`]);
    }
    if (HAS_DB) await deleteUserByEmail(SUPER_EMAIL).catch(() => undefined);
  });

  test("POST → fila SQL real → GET → 409 → PATCH → audit → resolve/cookie", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(
      !tableReady,
      "Migración 0010 sin apply (tabla tenants ausente) — ejecutar pnpm run db:migrate"
    );

    const pool = getPool();

    // 1) POST 201 + fila en public.tenants (status ACTIVE por default)
    const created = await ctx!.post("/api/admin/tenants", {
      data: { slug: SLUG, name: "Tenant Happy" },
    });
    expect(created.status()).toBe(201);
    const { tenant } = await created.json();
    expect(tenant.slug).toBe(SLUG);
    expect(tenant.status).toBe("ACTIVE");
    tenantId = tenant.id as string;
    expect(typeof tenantId).toBe("string");

    const { rows } = await pool.query(
      `SELECT id, slug, status FROM public.tenants WHERE slug = $1`,
      [SLUG]
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("ACTIVE");

    // 2) POST duplicado → 409
    const dup = await ctx!.post("/api/admin/tenants", { data: { slug: SLUG } });
    expect(dup.status()).toBe(409);
    expect(await dup.json()).toHaveProperty("error");

    // 3) GET listado paginado → 200 con la fila recién creada
    const list = await ctx!.get(`/api/admin/tenants?limit=100&offset=0`);
    expect(list.status()).toBe(200);
    const body = await list.json();
    expect(Array.isArray(body.tenants)).toBe(true);
    expect(typeof body.total).toBe("number");
    expect(
      body.tenants.some((t: { id: string }) => t.id === tenantId)
    ).toBe(true);

    // 4) PATCH name → 200 + DB actualizada
    const patchedName = await ctx!.patch(`/api/admin/tenants/${tenantId}`, {
      data: { name: "Renombrado" },
    });
    expect(patchedName.status()).toBe(200);
    expect((await patchedName.json()).tenant.name).toBe("Renombrado");

    // 5) PATCH status → SUSPENDED
    const suspended = await ctx!.patch(`/api/admin/tenants/${tenantId}`, {
      data: { status: "SUSPENDED" },
    });
    expect(suspended.status()).toBe(200);
    expect((await suspended.json()).tenant.status).toBe("SUSPENDED");
    const { rows: after } = await pool.query(
      `SELECT status FROM public.tenants WHERE id = $1`,
      [tenantId]
    );
    expect(after[0].status).toBe("SUSPENDED");

    // 6) audit_logs: CREATE con entity tenant y actor super-admin
    const { rows: auditCreate } = await pool.query(
      `SELECT id FROM audit_logs
       WHERE action_type = 'CREATE' AND entity_name = 'tenant'
         AND entity_id = $1 AND user_id = $2`,
      [tenantId, superId]
    );
    expect(auditCreate.length).toBeGreaterThan(0);

    // 7) audit_logs: UPDATE del patch de status
    const { rows: auditUpdate } = await pool.query(
      `SELECT id FROM audit_logs
       WHERE action_type = 'UPDATE' AND entity_name = 'tenant'
         AND entity_id = $1 AND user_id = $2`,
      [tenantId, superId]
    );
    expect(auditUpdate.length).toBeGreaterThan(0);

    // 8) 404 id inexistente y 404 id malformado (mismo body, sin oráculo)
    const missing = await ctx!.patch(`/api/admin/tenants/${MISSING_ID}`, {
      data: { status: "ACTIVE" },
    });
    expect(missing.status()).toBe(404);
    const malformed = await ctx!.patch("/api/admin/tenants/no-es-uuid", {
      data: { status: "ACTIVE" },
    });
    expect(malformed.status()).toBe(404);
    expect(await missing.json()).toEqual(await malformed.json());
  });

  test("resolve: SUSPENDED/inexistente → 404 idéntico; ACTIVE → cookie firmada; DELETE la limpia", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(
      !tableReady,
      "Migración 0010 sin apply (tabla tenants ausente) — ejecutar pnpm run db:migrate"
    );

    // A) tenant SUSPENDED (quedó suspendido en el test anterior) → 404
    const suspendedRes = await ctx!.post("/api/user/tenant/resolve", {
      data: { slug: SLUG },
    });
    expect(suspendedRes.status()).toBe(404);
    const suspendedBody = await suspendedRes.json();

    // B) slug inexistente → 404 con el MISMO body (anti-oráculo de enumeración)
    const missingRes = await ctx!.post("/api/user/tenant/resolve", {
      data: { slug: `${SLUG}_no_existe` },
    });
    expect(missingRes.status()).toBe(404);
    expect(await missingRes.json()).toEqual(suspendedBody);

    // C) slug malformado → 400 (Zod), distinto del 404 (no enumera)
    const badSlug = await ctx!.post("/api/user/tenant/resolve", {
      data: { slug: "Slug Invalido!" },
    });
    expect(badSlug.status()).toBe(400);

    // D) reactivar → 200 + Set-Cookie firmado httpOnly
    const reactivated = await ctx!.patch(`/api/admin/tenants/${tenantId}`, {
      data: { status: "ACTIVE" },
    });
    expect(reactivated.status()).toBe(200);

    const resolved = await ctx!.post("/api/user/tenant/resolve", {
      data: { slug: SLUG },
    });
    expect(resolved.status()).toBe(200);
    expect(await resolved.json()).toEqual({ tenantSlug: SLUG });
    const setCookie = resolved.headers()["set-cookie"] ?? "";
    expect(setCookie).toContain(`tenant_slug=${SLUG}.`);
    expect(setCookie.toLowerCase()).toContain("httponly");
    expect(setCookie.toLowerCase()).toContain("samesite=lax");
    expect(setCookie).toContain("Path=/");

    // E) DELETE → limpia la cookie (max-age 0 / valor vacío)
    const cleared = await ctx!.delete("/api/user/tenant/resolve");
    expect(cleared.status()).toBe(200);
    const clearCookie = (cleared.headers()["set-cookie"] ?? "").toLowerCase();
    expect(clearCookie).toContain("tenant_slug=");
    expect(clearCookie).toMatch(/max-age=0|expires=thu, 01 jan 1970/);
  });
});
