#!/usr/bin/env node
/**
 * Smoke HTTP sin auth — post-deploy (prod) y preview.
 * Verifica rutas públicas (health con sha del deploy + home). Node puro, sin dependencias.
 *
 * Uso:
 *   node scripts/smoke.mjs --env prod --base-url https://example.vercel.app --out smoke-report.json
 *   node scripts/smoke.mjs --env preview --base-url https://preview-xxx.vercel.app --sha deadbeef
 *
 * Base URL por defecto: --base-url > $SMOKE_BASE_URL > $NEXT_PUBLIC_BASE_URL.
 * SHA esperado: --sha > $GITHUB_SHA (env automática de Actions → el check de sha
 * se activa solo en CI) > null (local: health solo exige 2xx).
 *
 * Exit codes: 0 = OK · 1 = checks fallidos · 2 = error de uso/configuración.
 * Lógica pura testeable en scripts/smoke-lib.js (Jest: tests/unit/smoke.test.ts).
 * CHANGE_ID: 2026-11-01-tooling-infra
 */
import { writeFileSync } from "node:fs";
import {
  SMOKE_CHECKS,
  parseArgs,
  normalizeBaseUrl,
  evaluateCheck,
  buildReport,
  HELP_TEXT,
} from "./smoke-lib.js";

async function runCheck(check, baseUrl, timeoutMs, expectedSha) {
  const url = `${baseUrl}${check.path}`;
  const started = Date.now();
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "user-agent": "skeleton-smoke/1.0" },
    });
    // Body solo cuando el check lo necesita (marker o json-sha — no descargar cuerpos de más).
    const body = (check.marker || check.kind) && res.ok ? await res.text() : null;
    return evaluateCheck({
      id: check.id,
      path: check.path,
      status: res.status,
      ok: res.ok,
      durationMs: Date.now() - started,
      kind: check.kind ?? null,
      marker: check.marker ?? null,
      body,
      expectedSha,
      error: null,
    });
  } catch (err) {
    return evaluateCheck({
      id: check.id,
      path: check.path,
      status: null,
      ok: false,
      durationMs: Date.now() - started,
      kind: check.kind ?? null,
      marker: check.marker ?? null,
      body: null,
      expectedSha,
      error: err?.name === "TimeoutError" || err?.name === "AbortError"
        ? `timeout tras ${timeoutMs}ms`
        : String(err?.message ?? err),
    });
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(HELP_TEXT);
    process.exit(0);
  }
  if (args.errors.length > 0) {
    for (const e of args.errors) console.error(`error: ${e}`);
    console.error(HELP_TEXT);
    process.exit(2);
  }

  const rawBaseUrl = args.baseUrl
    || process.env.SMOKE_BASE_URL
    || process.env.NEXT_PUBLIC_BASE_URL
    || "http://localhost:3000";
  const normalized = normalizeBaseUrl(rawBaseUrl);
  if (!normalized.ok) {
    console.error(`error: ${normalized.error}`);
    process.exit(2);
  }
  const baseUrl = normalized.url;
  const expectedSha = args.sha || process.env.GITHUB_SHA || null;

  const startedAt = new Date().toISOString();
  const results = [];
  for (const check of SMOKE_CHECKS) {
    const result = await runCheck(check, baseUrl, args.timeoutMs, expectedSha);
    results.push(result);
    const mark = result.pass ? "✓" : "✗";
    const detail = result.error
      ? result.error
      : `status=${result.status}`
        + (result.expectedSha ? ` sha=${result.sha ?? "null"} (esperado ${result.expectedSha})` : "")
        + (result.markerMissing ? ` missing-marker=${result.expectedMarker}` : "")
        + (result.shaMismatch ? " sha-mismatch (deploy viejo?)" : "");
    console.error(`${mark} ${check.path} (${result.durationMs}ms) — ${detail}`);
  }
  const finishedAt = new Date().toISOString();

  const report = buildReport({
    env: args.env,
    baseUrl,
    timeoutMs: args.timeoutMs,
    results,
    startedAt,
    finishedAt,
  });

  console.log(JSON.stringify(report, null, 2));

  if (args.out) {
    writeFileSync(args.out, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    console.error(`reporte escrito en ${args.out}`);
  }

  process.exit(report.exitCode);
}

main().catch((err) => {
  console.error("error inesperado:", err);
  process.exit(2);
});
