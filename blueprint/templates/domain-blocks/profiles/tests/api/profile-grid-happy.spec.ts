/**
 * Happy-path del domain block profile_grid (SQL real contra NeonDB).
 * Ejercita el endpoint existente de secciones con el blockType inyectado
 * (registry + enum DB + validación de config). Guards 401/403 ya cubiertos
 * por guard.spec.ts del mismo endpoint.
 * @group api
 */
import { test, expect } from "@playwright/test";
import {
  cleanupMarketing,
  createAdminContext,
  createUser,
  deleteUserByEmail,
} from "./helpers";

const ADMIN_EMAIL = `admin-profile-grid-${Date.now()}@test.local`;
const ADMIN_PASSWORD = "TestPass123!";
const PREFIX = `profile-grid-${Date.now()}-`;

const HAS_DB = Boolean(process.env.DATABASE_URL);

test.describe("Domain block profile_grid — happy-path", () => {
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL (SQL real contra NeonDB)", () => {});
    return;
  }

  let ctx: Awaited<ReturnType<typeof createAdminContext>>;

  test.beforeAll(async () => {
    await createUser({ role: "ADMIN", email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    ctx = await createAdminContext(ADMIN_EMAIL, ADMIN_PASSWORD);
  });

  test.afterAll(async () => {
    await ctx.dispose();
    await cleanupMarketing(PREFIX);
    await deleteUserByEmail(ADMIN_EMAIL);
  });

  test("crear sección profile_grid persiste config validada (SQL real)", async () => {
    const create = await ctx.post("/api/admin/marketing/pages", {
      data: { slug: `${PREFIX}equipo`, title: "Equipo", status: "draft" },
    });
    expect(create.status()).toBe(201);
    const { page } = await create.json();

    const addSection = await ctx.post(`/api/admin/marketing/pages/${page.id}/sections`, {
      data: { blockType: "profile_grid", config: { title: "Equipo", limit: 4, columns: 2 } },
    });
    expect(addSection.status()).toBe(201);
    const { section } = await addSection.json();
    expect(section.blockType).toBe("profile_grid");
    expect(section.config).toMatchObject({ title: "Equipo", limit: 4, columns: 2 });

    // Defaults aplicados por parseBlockConfig antes de persistir
    const withDefaults = await ctx.post(`/api/admin/marketing/pages/${page.id}/sections`, {
      data: { blockType: "profile_grid", config: {} },
    });
    expect(withDefaults.status()).toBe(201);
    const { section: defaulted } = await withDefaults.json();
    expect(defaulted.config).toMatchObject({ limit: 6, columns: 3 });

    // Config inválida (limit fuera de rango) → 400
    const bad = await ctx.post(`/api/admin/marketing/pages/${page.id}/sections`, {
      data: { blockType: "profile_grid", config: { limit: 99 } },
    });
    expect(bad.status()).toBe(400);
  });
});
