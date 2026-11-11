/**
 * Aislamiento multi-tenant con PG real — Fase P, AC-2 + AC-4 + AC-7
 * (change 2026-11-01-multitenancy · feature-spec §5 · technical-design §6).
 *
 * Qué valida (SQL directo, sin servidor Next):
 *  - AC-2: filas escritas con `withTenant(A)` NO se leen desde `withTenant(B)`,
 *    desde `withPublic` (public) ni desde el `db` base (sin tenant = baseline);
 *    `SHOW search_path` vuelve al default tras COMMIT y tras ROLLBACK (cero
 *    fuga por reuse del pool); transacciones concurrentes (pool max 5) no
 *    cruzan schemas.
 *  - AC-4: `scripts/provision-tenant.ts` es idempotente (2ª corrida = no-op).
 *  - AC-7: `assertTenantExists` con fila real ⇒ ok; slug sin fila ⇒ 404.
 *
 * Cómo correrlo con el PG local (requiere 0010 aplicada + `pnpm run db:verify`):
 *
 *   DATABASE_URL="postgresql://qa:qa@localhost:5433/skeleton" \
 *     npx jest tests/unit/tenant-isolation.test.ts --coverage=false
 *
 * Sin DATABASE_URL la suite se skipea (skip ambiental, patrón de los API tests).
 * 0010 está aplicada en PG local (2026-11-01); en Neon queda pendiente por
 * convención ⇒ con una URL sin 0010 el preflight falla con instrucción
 * accionable (no se provisiona a ciegas contra una DB sin template).
 * Limpieza hermética: filas de `public.tenants` + `DROP SCHEMA ... CASCADE`.
 * @jest-environment node
 */
import { spawnSync } from "child_process";
import * as path from "path";
import { Pool } from "pg";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { contactMessages } from "@/lib/db/schema";
import {
  withTenant,
  withPublic,
  assertTenantExists,
  TenantNotFoundError,
} from "@/lib/db/tenant";
import { findTenantBySlug } from "@/lib/db/queries/tenant-queries";

// FL5 (port desde educ-ate): sin timeout propio — la política vive en
// jest.config.testTimeout (120_000, un solo punto de verdad). El
// jest.setTimeout(60_000) anterior PISABA el global y esta suite (la más
// pesada: DDL de schemas) seguía cayendo en la corrida completa.
const HAS_DB = Boolean(process.env.DATABASE_URL);
const describeIfDb = HAS_DB ? describe : describe.skip;

const RUN = Date.now();
const SLUG_A = `iso_a_${RUN}`;
const SLUG_B = `iso_b_${RUN}`;
const MARKER_A = `aislamiento-a-${RUN}@test.local`;
const MARKER_B = `aislamiento-b-${RUN}@test.local`;
const CONC_A = `conc-a-${RUN}@test.local`;
const CONC_B = `conc-b-${RUN}@test.local`;

type ShowResult = { rows: Array<{ search_path: string }> };

/** Provisiona vía el script real (CLI). 2ª corrida sobre el mismo slug = no-op (AC-4). */
function provision(slug: string): void {
  const tsx = path.join(process.cwd(), "node_modules", ".bin", "tsx");
  const r = spawnSync(tsx, ["scripts/provision-tenant.ts", slug], {
    encoding: "utf8",
    env: process.env,
  });
  if (r.status !== 0) {
    throw new Error(`provision falló para "${slug}" (exit ${r.status}):\n${r.stderr || r.stdout}`);
  }
}

async function showSearchPath(): Promise<string> {
  const res = (await db.execute(sql`SHOW search_path`)) as unknown as ShowResult;
  return res.rows[0]?.search_path ?? "";
}

describeIfDb("Aislamiento multi-tenant con PG real (AC-2/AC-4/AC-7)", () => {
  let pool: Pool;

  beforeAll(async () => {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_URL?.includes("neon.tech") ? { rejectUnauthorized: false } : false,
    });
    // Preflight 0010 (AGENTS.md: verificar columnas/objetos tras db:migrate).
    const pre = await pool.query(
      `SELECT to_regclass('public.tenants') AS tenants, to_regclass('app_template.contact_messages') AS template`
    );
    if (!pre.rows[0]?.tenants || !pre.rows[0]?.template) {
      throw new Error(
        "migración 0010 sin aplicar en esta DB: corre " +
          '`DATABASE_URL="postgresql://qa:qa@localhost:5433/skeleton" pnpm run db:migrate && pnpm run db:verify` ' +
          "antes de este test (en Neon 0010 queda pendiente por convención)"
      );
    }
    provision(SLUG_A);
    provision(SLUG_B);
    await pool.query(`INSERT INTO tenants (slug, name) VALUES ($1, 'Tenant A'), ($2, 'Tenant B')`, [
      SLUG_A,
      SLUG_B,
    ]);
  });

  afterAll(async () => {
    // Cierra el pool real de la app (drizzle $client no está en los tipos): sin esto Jest queda con handle abierto.
    await (db as unknown as { $client: Pool }).$client.end().catch(() => undefined);
    if (!pool) return;
    // Slugs generados en runtime (Date.now) — interpolación segura.
    await pool
      .query(`DELETE FROM tenants WHERE slug IN ($1, $2)`, [SLUG_A, SLUG_B])
      .catch(() => undefined);
    for (const slug of [SLUG_A, SLUG_B]) {
      await pool.query(`DROP SCHEMA IF EXISTS "${slug}" CASCADE`).catch(() => undefined);
    }
    await pool.end().catch(() => undefined);
  });

  it("AC-2: filas de withTenant(A) invisibles desde B, public y db base (baseline); search_path limpio tras COMMIT", async () => {
    // Dentro de la tx: search_path efectivamente tenant-scoped (mecanismo SET LOCAL).
    await withTenant(SLUG_A, async (tx) => {
      const sp = (await tx.execute(sql`SHOW search_path`)) as unknown as ShowResult;
      expect(sp.rows[0]?.search_path).toContain(SLUG_A);
      await tx.insert(contactMessages).values({
        name: "Visitante A",
        email: MARKER_A,
        message: "aislamiento AC-2: fila escrita en el tenant A",
      });
    });

    // Físicamente vive en el schema del tenant A (consulta calificada, ajena al search_path).
    const physical = await pool.query(
      `SELECT count(*)::int AS n FROM "${SLUG_A}"."contact_messages" WHERE email = $1`,
      [MARKER_A]
    );
    expect(physical.rows[0].n).toBe(1);

    // No se lee desde el tenant B.
    const fromB = await withTenant(SLUG_B, (tx) =>
      tx.select().from(contactMessages).where(eq(contactMessages.email, MARKER_A))
    );
    expect(fromB).toHaveLength(0);

    // No se lee desde public (withPublic) ni existe físicamente en public.
    const fromPublic = await withPublic((tx) =>
      tx.select().from(contactMessages).where(eq(contactMessages.email, MARKER_A))
    );
    expect(fromPublic).toHaveLength(0);
    const physicalPublic = await pool.query(
      `SELECT count(*)::int AS n FROM public.contact_messages WHERE email = $1`,
      [MARKER_A]
    );
    expect(physicalPublic.rows[0].n).toBe(0);

    // Sin tenant (db base) = baseline byte-igual: cero filas del tenant.
    const baseline = await db.select().from(contactMessages).where(eq(contactMessages.email, MARKER_A));
    expect(baseline).toHaveLength(0);

    // Cero leakage tras COMMIT: SET LOCAL revierte y la conexión vuelve limpia al pool.
    expect(await showSearchPath()).not.toContain(SLUG_A);
  });

  it("AC-2: ROLLBACK dentro de withTenant tampoco deja search_path en el pool", async () => {
    await expect(
      withTenant(SLUG_A, async () => {
        throw new Error("rollback forzado AC-2");
      })
    ).rejects.toThrow("rollback forzado AC-2");
    expect(await showSearchPath()).not.toContain(SLUG_A);
  });

  it("AC-2: transacciones concurrentes (pool max 5) no cruzan schemas entre tenants", async () => {
    // Interleaved A/B: si un SET LOCAL se filtrara, un insert caería en el schema equivocado.
    await Promise.all([
      withTenant(SLUG_A, (tx) =>
        tx.insert(contactMessages).values({ name: "conc", email: CONC_A, message: "A" })
      ),
      withTenant(SLUG_B, (tx) =>
        tx.insert(contactMessages).values({ name: "conc", email: CONC_B, message: "B" })
      ),
      withTenant(SLUG_A, (tx) => tx.select().from(contactMessages)),
      withTenant(SLUG_B, (tx) => tx.select().from(contactMessages)),
      withTenant(SLUG_A, (tx) => tx.select().from(contactMessages)),
      withTenant(SLUG_B, (tx) => tx.select().from(contactMessages)),
    ]);

    const seenInA = await withTenant(SLUG_A, (tx) =>
      tx.select().from(contactMessages).where(eq(contactMessages.email, CONC_A))
    );
    const seenInB = await withTenant(SLUG_B, (tx) =>
      tx.select().from(contactMessages).where(eq(contactMessages.email, CONC_B))
    );
    const crossA = await withTenant(SLUG_A, (tx) =>
      tx.select().from(contactMessages).where(eq(contactMessages.email, CONC_B))
    );
    const crossB = await withTenant(SLUG_B, (tx) =>
      tx.select().from(contactMessages).where(eq(contactMessages.email, CONC_A))
    );
    expect(seenInA).toHaveLength(1);
    expect(seenInB).toHaveLength(1);
    expect(crossA).toHaveLength(0);
    expect(crossB).toHaveLength(0);
    expect(await showSearchPath()).not.toContain(SLUG_A);
  });

  it("AC-4: segunda corrida del provision sobre el mismo slug es no-op exitoso", () => {
    // Ya provisionado en beforeAll ⇒ 0 statements aplicados, exit 0, sin duplicados.
    provision(SLUG_A);
  });

  it("AC-7: assertTenantExists pasa con fila real y lanza 404 sin fila", async () => {
    const tenant = await findTenantBySlug(SLUG_A);
    expect(tenant?.slug).toBe(SLUG_A);
    await expect(assertTenantExists(SLUG_A)).resolves.toBeUndefined();
    await expect(assertTenantExists(`no_registrado_${RUN}`)).rejects.toBeInstanceOf(TenantNotFoundError);
  });

  it("sanidad: la fila del tenant B solo vive en su schema (baseline pública intacta)", async () => {
    await withTenant(SLUG_B, (tx) =>
      tx.insert(contactMessages).values({
        name: "Visitante B",
        email: MARKER_B,
        message: "aislamiento AC-2: fila escrita en el tenant B",
      })
    );
    const inB = await pool.query(
      `SELECT count(*)::int AS n FROM "${SLUG_B}"."contact_messages" WHERE email = $1`,
      [MARKER_B]
    );
    const inA = await withTenant(SLUG_A, (tx) =>
      tx.select().from(contactMessages).where(eq(contactMessages.email, MARKER_B))
    );
    const inPublic = await pool.query(
      `SELECT count(*)::int AS n FROM public.contact_messages WHERE email IN ($1, $2)`,
      [MARKER_A, MARKER_B]
    );
    expect(inB.rows[0].n).toBe(1);
    expect(inA).toHaveLength(0);
    expect(inPublic.rows[0].n).toBe(0);
  });
});
