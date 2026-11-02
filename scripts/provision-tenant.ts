/**
 * provision-tenant.ts — provisión del schema Postgres de un tenant nuevo
 * (Fase P multi-tenancy — change 2026-11-01-multitenancy, technical-design §3).
 *
 * Uso:  DATABASE_URL="postgres://..." npx tsx scripts/provision-tenant.ts <slug> [--dry-run]
 *
 * Flujo (mejora anti-drift sobre baches — descubre migraciones del journal):
 *  1. Valida slug `^[a-z0-9_]{2,100}$` (app_template rechazado) → exit 1.
 *  2. Lee `drizzle/meta/_journal.json`, itera entradas EN ORDEN idx, resuelve
 *     `drizzle/<tag>.sql` y selecciona SOLO los statements que referencian
 *     `"app_template"` (el DDL público — p.ej. `CREATE TABLE "tenants"` — queda
 *     excluido automáticamente; un statement mixto público+template → warn+skip).
 *  3. Reemplaza `"app_template"` → `"<slug>"`.
 *  4. Ejecuta en UNA transacción sobre un `pg.Client` dedicado (nunca el pool
 *     de la app): `BEGIN` → `SET LOCAL search_path TO "<slug>", public` →
 *     statements → `COMMIT`. DDL transaccional ⇒ segunda corrida = no-op
 *     (CREATE SCHEMA IF NOT EXISTS + to_regclass/pg_indexes por statement) y
 *     fallo a mitad ⇒ ROLLBACK total = cero schema parcial.
 *  5. `--dry-run`: imprime los statements transformados sin tocar la DB
 *     (no requiere DATABASE_URL).
 *
 * Limitaciones documentadas (db-plan.md / migration-notes.md):
 *  - NO crea la fila en `public.tenants`: sin ella `assertTenantExists` → 404.
 *    El registro de tenants es Fase Q (CRUD admin).
 *  - Template = solo statements `"app_template"` (dominio público: users,
 *    sessions, audit, marketing NO se duplican por tenant — D3).
 */
import fs from "fs";
import path from "path";
import { Client } from "pg";

export const TENANT_TEMPLATE_SLUG = "app_template";
export const TENANT_SLUG_RE = /^[a-z0-9_]{2,100}$/;

export type TemplateFile = { tag: string; sql: string };

/** Slug válido: `^[a-z0-9_]{2,100}$` y nunca el slug template. `null` = rechazado. */
export function validateTenantSlug(raw: string | undefined | null): string | null {
  if (!raw || !TENANT_SLUG_RE.test(raw) || raw === TENANT_TEMPLATE_SLUG) return null;
  return raw;
}

/** Parte un archivo de migración por el breakpoint de drizzle-kit. */
export function splitStatements(sql: string): string[] {
  return sql
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Descubrimiento anti-drift: resuelve los archivos del journal EN ORDEN idx
 * (no hardcodea filenames como baches). `readSql(tag)` → `null` si el archivo
 * falta ⇒ journal incompleto = error accionable.
 */
export function readTemplateFiles(
  journal: unknown,
  readSql: (tag: string) => string | null
): TemplateFile[] {
  const entries = (journal as { entries?: unknown } | null | undefined)?.entries;
  if (!Array.isArray(entries)) return [];

  const ordered = entries
    .map((e) => ({ idx: (e as { idx?: unknown })?.idx, tag: (e as { tag?: unknown })?.tag }))
    .filter((e): e is { idx: number; tag: string } => typeof e.idx === "number" && typeof e.tag === "string")
    .sort((a, b) => a.idx - b.idx);

  return ordered.map(({ tag }) => {
    const sql = readSql(tag);
    if (sql === null) throw new Error(`falta drizzle/${tag}.sql (journal incompleto)`);
    return { tag, sql };
  });
}

/** Statement mixto: menciona el template Y crea/altera una tabla pública sin calificar. */
function isMixedPublicTemplate(stmt: string, templateSlug: string): boolean {
  return new RegExp(`(?:CREATE|ALTER)\\s+TABLE\\s+"(?!${templateSlug}")`, "i").test(stmt);
}

/**
 * Selecciona solo los statements DDL del template (technical-design §3.2):
 * filtrado por `"app_template"` → el DDL público queda excluido automáticamente;
 * statements mixtos público+template → warn + skip (edge case del spec).
 */
export function selectTemplateStatements(
  files: TemplateFile[],
  templateSlug = TENANT_TEMPLATE_SLUG
): string[] {
  const token = `"${templateSlug}"`;
  const out: string[] = [];
  for (const { tag, sql } of files) {
    for (const stmt of splitStatements(sql)) {
      if (!stmt.includes(token)) continue;
      if (isMixedPublicTemplate(stmt, templateSlug)) {
        console.warn(`[provision-tenant] ⚠ statement mixto público+template omitido (${tag}): ${stmt.slice(0, 80)}…`);
        continue;
      }
      out.push(stmt);
    }
  }
  return out;
}

/** Reemplaza el token del template por el slug del tenant (slug ya validado). */
export function transformTemplateStatement(stmt: string, slug: string): string {
  return stmt.replaceAll(`"${TENANT_TEMPLATE_SLUG}"`, `"${slug}"`);
}

/** Parse del CLI: `--dry-run` + slug posicional. */
export function parseCli(argv: string[]): { slug: string | null; dryRun: boolean } {
  const dryRun = argv.includes("--dry-run");
  const slug = argv.find((a) => !a.startsWith("--")) ?? null;
  return { slug, dryRun };
}

/** Idempotencia por statement: tabla ya existe (to_regclass) / índice ya existe (pg_indexes). */
async function statementExists(client: Client, stmt: string): Promise<boolean> {
  const table = stmt.match(/^CREATE TABLE "([^"]+)"\."([^"]+)"/);
  if (table) {
    const r = await client.query(`SELECT to_regclass($1) AS reg`, [`${table[1]}.${table[2]}`]);
    return r.rows[0]?.reg != null;
  }
  const idx = stmt.match(/^CREATE (?:UNIQUE )?INDEX "([^"]+)" ON "([^"]+)"/);
  if (idx) {
    const r = await client.query(
      `SELECT 1 FROM pg_indexes WHERE schemaname = $1 AND indexname = $2`,
      [idx[2], idx[1]]
    );
    return (r.rowCount ?? 0) > 0;
  }
  return false;
}

async function provision(slug: string, dryRun: boolean): Promise<void> {
  const root = process.cwd();
  const journalPath = path.join(root, "drizzle", "meta", "_journal.json");
  if (!fs.existsSync(journalPath)) throw new Error("no existe drizzle/meta/_journal.json");

  let journal: unknown;
  try {
    journal = JSON.parse(fs.readFileSync(journalPath, "utf8"));
  } catch (e) {
    throw new Error(`journal inválido: ${(e as Error).message}`, { cause: e });
  }

  const files = readTemplateFiles(journal, (tag) => {
    const p = path.join(root, "drizzle", `${tag}.sql`);
    return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null;
  });

  const statements = selectTemplateStatements(files).map((s) => transformTemplateStatement(s, slug));
  if (statements.length === 0) {
    throw new Error(
      `template vacío: revisa drizzle.config/tenant-schema.ts (db:generate no emitió DDL "${TENANT_TEMPLATE_SLUG}")`
    );
  }

  if (dryRun) {
    console.log(`[provision-tenant] --dry-run: ${statements.length} statements para schema "${slug}" (sin tocar la DB):`);
    for (const s of statements) console.log(`  ${s.replace(/\s+/g, " ").slice(0, 160)}`);
    return;
  }

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL no configurada.");

  const client = new Client({
    connectionString: url,
    ssl: url.includes("neon.tech") ? { rejectUnauthorized: false } : false,
  });
  await client.connect();

  let current = "";
  try {
    await client.query("BEGIN");
    try {
      await client.query(`SET LOCAL search_path TO "${slug}", public`);
      let applied = 0;
      let skipped = 0;
      for (const stmt of statements) {
        current = stmt;
        if (await statementExists(client, stmt)) {
          skipped += 1;
          continue;
        }
        await client.query(stmt);
        applied += 1;
      }
      await client.query("COMMIT");
      console.log(`[provision-tenant] ✓ schema "${slug}" provisionado (${applied} statements, ${skipped} ya existentes).`);
      console.log('[provision-tenant] ℹ Sin fila en public.tenants → assertTenantExists → 404. Registro: Fase Q.');
    } catch (e) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // conexión caída: el error original manda (el mensaje accionable lo emite el catch externo)
      }
      throw e;
    }
  } catch (e) {
    console.error(`[provision-tenant] ✗ ${e instanceof Error ? e.message : String(e)}`);
    console.error(`[provision-tenant]   statement en curso: ${current.replace(/\s+/g, " ").slice(0, 160)}`);
    console.error(`[provision-tenant]   ROLLBACK hecho (sin schema parcial). Si quedó resto de una corrida anterior, limpia con: DROP SCHEMA "${slug}" CASCADE`);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}

async function main(): Promise<void> {
  const { slug: rawSlug, dryRun } = parseCli(process.argv.slice(2));
  const slug = validateTenantSlug(rawSlug);
  if (!slug) {
    console.error('[provision-tenant] ✗ Uso: DATABASE_URL="postgres://..." npx tsx scripts/provision-tenant.ts <slug> [--dry-run]');
    console.error(`[provision-tenant]   slug: solo minúsculas, números y guion bajo (2-100 chars); "${TENANT_TEMPLATE_SLUG}" está reservado`);
    process.exit(1);
  }
  await provision(slug, dryRun);
}

// Ejecución directa (npx tsx …): los tests importan las funciones puras sin correr main.
if (process.argv[1]?.endsWith("provision-tenant.ts") || process.argv[1]?.endsWith("provision-tenant.js")) {
  main().catch((e) => {
    console.error(`[provision-tenant] ✗ ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
}
