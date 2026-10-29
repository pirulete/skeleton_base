/**
 * E2E navegable — domain block profile_grid.
 * Crea vía API admin una página publicada con sección profile_grid + 2 perfiles
 * (SQL real), visita /{slug} y aserta que los nombres renderizan. También que
 * una sección con config inválida no rompe la página (tolerancia del renderer).
 * Skips ambientales documentados: servidor y DATABASE_URL.
 * @group e2e
 */
import { test, expect } from "@playwright/test";
import {
  BASE_URL,
  cleanupMarketing,
  createAdminContext,
  createUser,
  deleteUserByEmail,
  getPool,
} from "../api/admin/marketing/helpers";

const ADMIN_EMAIL = `e2e-profile-grid-${Date.now()}@test.local`;
const ADMIN_PASSWORD = "TestPass123!";
const PREFIX = `profile-grid-e2e-${Date.now()}-`;
const PROFILE_NAMES = [`${PREFIX}Ada`, `${PREFIX}Grace`];

let serverProbe: Promise<boolean> | null = null;
function serverUp(): Promise<boolean> {
  if (!serverProbe) {
    serverProbe = fetch(`${BASE_URL}/api/auth/csrf`, { signal: AbortSignal.timeout(2500) })
      .then((res) => res.ok)
      .catch(() => false);
  }
  return serverProbe;
}

/** Tabla creada por la migración generada al inyectar el block (sin apply → skip). */
async function profilesTableReady(): Promise<boolean> {
  try {
    const { rows } = await getPool().query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'domain_profiles' AND column_name = 'sort_order'`
    );
    return rows.length > 0;
  } catch {
    return false;
  }
}

async function seedProfiles() {
  const pool = getPool();
  for (const [i, name] of PROFILE_NAMES.entries()) {
    await pool.query(
      `INSERT INTO domain_profiles (id, name, role, headline, sort_order, published, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, 'Rol', 'Headline', $2, true, now(), now())`,
      [name, i + 1]
    );
  }
}

test.describe("Domain block profile_grid — E2E público", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!process.env.DATABASE_URL, "Requiere DATABASE_URL (SQL real: página + perfiles)");
    test.skip(!(await profilesTableReady()), "Migración del domain block sin apply — corré pnpm run db:generate + db:migrate");
  });

  test.afterAll(async () => {
    if (!process.env.DATABASE_URL) return;
    const pool = getPool();
    await pool.query(`DELETE FROM domain_profiles WHERE name LIKE $1`, [`${PREFIX}%`]);
    await cleanupMarketing(PREFIX);
    await deleteUserByEmail(ADMIN_EMAIL);
  });

  test("página publicada con profile_grid renderiza los perfiles", async ({ page }) => {
    await createUser({ role: "ADMIN", email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    const ctx = await createAdminContext(ADMIN_EMAIL, ADMIN_PASSWORD);
    try {
      // Página publicada + sección profile_grid vía API admin
      const create = await ctx.post("/api/admin/marketing/pages", {
        data: { slug: `${PREFIX}equipo`, title: "Equipo", status: "published" },
      });
      expect(create.status()).toBe(201);
      const { page: cmsPage } = await create.json();
      const addSection = await ctx.post(`/api/admin/marketing/pages/${cmsPage.id}/sections`, {
        data: { blockType: "profile_grid", config: { title: "Nuestro equipo" } },
      });
      expect(addSection.status()).toBe(201);

      await seedProfiles();

      await page.goto(`/${cmsPage.slug}`);
      await expect(page.getByRole("heading", { name: "Nuestro equipo" })).toBeVisible({ timeout: 10_000 });
      for (const name of PROFILE_NAMES) {
        await expect(page.getByText(name)).toBeVisible();
      }

      // Tolerancia (AC3): sección con config inválida no rompe la página pública
      const pool = getPool();
      await pool.query(
        `INSERT INTO marketing_sections (id, page_id, block_type, config, sort_order, created_at, updated_at)
         VALUES (gen_random_uuid(), $1, 'stats', '{"nope": true}', 99, now(), now())`,
        [cmsPage.id]
      );
      await page.reload();
      await expect(page.getByRole("heading", { name: "Nuestro equipo" })).toBeVisible({ timeout: 10_000 });
      for (const name of PROFILE_NAMES) {
        await expect(page.getByText(name)).toBeVisible();
      }
    } finally {
      await ctx.dispose();
      await deleteUserByEmail(ADMIN_EMAIL);
    }
  });
});
