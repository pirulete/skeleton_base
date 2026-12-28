#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports -- script CJS intencional */
/**
 * Precheck de latencia de la DB para el gate `api_tests` (Fase 3.3).
 *
 * Mide connect + N queries `select 1` en UNA conexión (estado estacionario:
 * las mediciones que crean una conexión por query solo miden TCP+TLS+auth y
 * engañan) y clasifica:
 *
 *   exit 0 → DB sana  (o sin DATABASE_URL: el gate corre la suite igual, que
 *            skipea los tests SQL de forma honesta — comportamiento previo)
 *   exit 3 → DB degradada ⇒ el gate la SALTA con warning visible (una suite a
 *            RTT alto no completa en su timeout; CI sigue corriendo tests/api/
 *            como señal independiente con red de GitHub)
 *   exit 1 → DATABASE_URL definida pero inaccesible ⇒ el gate FALLA (una caída
 *            con la env puesta es un problema real, no una red lenta)
 *
 * Umbral: `--max` / `API_TESTS_MAX_DB_LATENCY_MS` (default 300 ms).
 * Contexto (educ-ate, fix 2026-11-27): ruta ISP→pooler de Neon ~150 ms
 * sostenido; episodios con loss suben a 1200-2200 ms ⇒ ECONNRESET y suites
 * que no completan.
 *
 * Uso: node scripts/db-latency.js [--samples N] [--max MS]
 * Exit: 0 sana · 3 degradada · 1 inaccesible (con DATABASE_URL)
 */
"use strict";

try {
  // dotenv opcional: si no está, se usa process.env tal cual.
  require("dotenv").config({ path: [".env.local", ".env"], override: false, quiet: true });
} catch {
  /* sin dotenv — DATABASE_URL debe venir del entorno */
}

const args = process.argv.slice(2);
function arg(flag, fallback) {
  const i = args.indexOf(flag);
  return i !== -1 && args[i + 1] != null ? args[i + 1] : fallback;
}

const SAMPLES = Number(arg("--samples", process.env.DB_LATENCY_SAMPLES || 5));
const MAX = Number(arg("--max", process.env.API_TESTS_MAX_DB_LATENCY_MS || 300));

async function main() {
  if (!process.env.DATABASE_URL) {
    // Sin env no hay nada que medir: el gate corre la suite igual (los tests
    // SQL skipean) — mismo comportamiento que antes del precheck.
    console.log("[db-latency] sin DATABASE_URL — precheck omitido (la suite skipea los tests SQL)");
    process.exit(0);
  }

  let Client;
  try {
    ({ Client } = require("pg"));
  } catch {
    console.error("[db-latency] pg no disponible");
    process.exit(1);
  }

  const client = new Client({ connectionString: process.env.DATABASE_URL });
  const tConnect = Date.now();
  try {
    await client.connect();
  } catch (err) {
    console.error(`[db-latency] connect FALLÓ (${Date.now() - tConnect} ms): ${err.message}`);
    process.exit(1); // inaccesible ≠ degradada
  }
  const connectMs = Date.now() - tConnect;

  const times = [];
  try {
    for (let i = 0; i < SAMPLES; i += 1) {
      const t = Date.now();
      await client.query("select 1");
      times.push(Date.now() - t);
    }
  } catch (err) {
    console.error(`[db-latency] query FALLÓ: ${err.message}`);
    process.exit(1);
  } finally {
    await client.end().catch(() => undefined);
  }

  const avg = Math.round(times.reduce((a, b) => a + b, 0) / times.length);
  const line = `[db-latency] connect=${connectMs}ms queries=${times.join("/")}ms avg=${avg}ms (max ${MAX}ms)`;

  if (avg > MAX) {
    console.warn(`⚠️ ${line}`);
    console.warn(
      `⚠️ DB degradada: avg ${avg}ms > ${MAX}ms → api_tests se SALTA con warning. ` +
        `CI ejecuta tests/api/ como señal independiente. Bajar el umbral exige re-validar la suite en esas condiciones.`
    );
    process.exit(3);
  }
  console.log(`✅ ${line}`);
  process.exit(0);
}

main().catch((err) => {
  console.error(`[db-latency] ERR ${err.message}`);
  process.exit(1);
});
