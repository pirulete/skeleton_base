#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports -- script CJS intencional */
/**
 * verify-migration-columns.js
 *
 * After db:migrate, verify that columns added by recent migrations actually exist
 * in the real database. Prevents silent failures where Drizzle tracks a migration
 * as applied but the SQL never executed (el migrador puede reportar "exitoso"
 * aunque el SQL no se ejecutó — regla de AGENTS.md).
 *
 * Port de latampay/scripts/verify-migration-columns.js con exports puros
 * (`parseAddColumns`/`selectMigrations`) testeables con Jest
 * (tests/unit/db-verify.test.ts).
 *
 * CHANGE_ID: 2026-11-01-tooling-infra
 *
 * Usage:
 *   node scripts/verify-migration-columns.js [--last N] [--database-url URL]
 *   pnpm run db:verify -- --last 9
 *
 * Options:
 *   --last N          Check the last N migrations (default: 5)
 *   --database-url    DATABASE_URL override (default: process.env.DATABASE_URL)
 *
 * Exit codes:
 *   0  All columns verified (o journal sin migraciones)
 *   1  Missing column detected
 *   2  Configuration error (no DATABASE_URL)
 */

const { Client } = require("pg");
const fs = require("fs");
const path = require("path");

const JOURNAL_PATH = path.join(__dirname, "..", "drizzle", "meta", "_journal.json");
const DRIZZLE_DIR = path.join(__dirname, "..", "drizzle");
const DEFAULT_LAST = 5;

/**
 * Parsea los argv del CLI.
 * @param {string[]} [argv]
 * @returns {{ last: number, databaseUrl: string|undefined }}
 */
function parseArgs(argv = process.argv.slice(2)) {
  const args = argv;
  const opts = { last: DEFAULT_LAST, databaseUrl: process.env.DATABASE_URL };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--last" && args[i + 1]) opts.last = parseInt(args[i + 1], 10);
    if (args[i] === "--database-url" && args[i + 1]) opts.databaseUrl = args[i + 1];
  }
  if (!Number.isFinite(opts.last) || opts.last <= 0) opts.last = DEFAULT_LAST;
  return opts;
}

/**
 * Selecciona los últimos N entries del journal (clamp: N mayor que el total →
 * todos; journal malformado → []).
 * @param {unknown} journal — objeto journal de Drizzle ({ entries: [...] })
 * @param {number} n
 * @returns {Array<{ tag: string }>}
 */
function selectMigrations(journal, n) {
  const entries =
    journal && typeof journal === "object" && Array.isArray(journal.entries)
      ? journal.entries
      : [];
  const count = Number.isFinite(n) && n > 0 ? Math.min(n, entries.length) : Math.min(DEFAULT_LAST, entries.length);
  return entries.slice(-count);
}

/**
 * Extrae los ADD COLUMN de un SQL de migración (con o sin IF NOT EXISTS, con o
 * sin la palabra COLUMN). CREATE TABLE / ALTER TYPE ADD VALUE se ignoran.
 * @param {string} sqlContent
 * @returns {Array<{ table: string, column: string }>}
 */
function parseAddColumns(sqlContent) {
  const results = [];
  // Match: ALTER TABLE "table_name" ADD [COLUMN] [IF NOT EXISTS] "column_name" ...
  const regex = /ALTER\s+TABLE\s+"([^"]+)"\s+ADD\s+(?:COLUMN\s+)?IF\s+NOT\s+EXISTS\s+"([^"]+)"/gi;
  let match;
  while ((match = regex.exec(sqlContent)) !== null) {
    results.push({ table: match[1], column: match[2] });
  }
  // Also match without IF NOT EXISTS
  const regex2 = /ALTER\s+TABLE\s+"([^"]+)"\s+ADD\s+(?:COLUMN\s+)?"([^"]+)"/gi;
  while ((match = regex2.exec(sqlContent)) !== null) {
    if (!results.some((r) => r.table === match[1] && r.column === match[2])) {
      results.push({ table: match[1], column: match[2] });
    }
  }
  return results;
}

/**
 * Lee el journal y devuelve los últimos N entries.
 * @param {number} count
 * @returns {Array<{ tag: string }>}
 */
function getRecentMigrations(count) {
  if (!fs.existsSync(JOURNAL_PATH)) {
    console.error("❌ Journal not found:", JOURNAL_PATH);
    return [];
  }
  const journal = JSON.parse(fs.readFileSync(JOURNAL_PATH, "utf8"));
  return selectMigrations(journal, count);
}

/**
 * Verifica columnas contra information_schema.columns.
 * @param {import("pg").Client} client
 * @param {Array<{ table: string, column: string }>} columns
 * @returns {Promise<Array<{ table: string, column: string }>>}
 */
async function verifyColumns(client, columns) {
  const missing = [];
  for (const { table, column } of columns) {
    const res = await client.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = $2`,
      [table, column]
    );
    if (res.rows.length === 0) {
      missing.push({ table, column });
    }
  }
  return missing;
}

async function main() {
  const opts = parseArgs();

  if (!opts.databaseUrl) {
    console.error("❌ DATABASE_URL not set. Use --database-url or set env var.");
    process.exit(2);
  }

  const entries = getRecentMigrations(opts.last);
  if (entries.length === 0) {
    console.log("ℹ️  No migrations found in journal. Skipping verification.");
    process.exit(0);
  }

  const client = new Client({ connectionString: opts.databaseUrl });
  await client.connect();

  const allColumns = [];

  for (const entry of entries) {
    const sqlFile = path.join(DRIZZLE_DIR, `${entry.tag}.sql`);
    if (!fs.existsSync(sqlFile)) continue;

    const sql = fs.readFileSync(sqlFile, "utf8");
    const columns = parseAddColumns(sql);
    if (columns.length > 0) {
      console.log(`📋 ${entry.tag}: ${columns.length} column(s) to verify`);
      allColumns.push(...columns.map((c) => ({ ...c, migration: entry.tag })));
    }
  }

  if (allColumns.length === 0) {
    console.log("✅ No ADD COLUMN statements found in recent migrations. Nothing to verify.");
    await client.end();
    process.exit(0);
  }

  console.log(`\n🔍 Verifying ${allColumns.length} column(s) in database...\n`);

  const missing = await verifyColumns(client, allColumns);

  await client.end();

  if (missing.length > 0) {
    console.error("❌ MISSING COLUMNS:");
    for (const { table, column } of missing) {
      console.error(`   - ${table}.${column}`);
    }
    console.error("\nMigration tracking says applied, but column does not exist.");
    console.error("Fix: execute the SQL manually or re-run db:migrate with clean tracking.");
    process.exit(1);
  }

  console.log("✅ All columns verified in database.");
  process.exit(0);
}

if (require.main === module) {
  main().catch((err) => {
    console.error("❌ Error:", err.message);
    process.exit(1);
  });
}

module.exports = { parseAddColumns, selectMigrations, getRecentMigrations, parseArgs };
