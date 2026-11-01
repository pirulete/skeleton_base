/**
 * Lógica pura de scripts/smoke.mjs — extraída para testeabilidad con Jest (CJS).
 * Sin dependencias: solo funciones puras de parseo/evaluación de resultados.
 *
 * Port de latampay/scripts/smoke-lib.js adaptado (Fase O, D7/D9):
 * - SIN headers de seguridad (D9: no forman parte del alcance del smoke);
 * - SMOKE_CHECKS propio: health con kind "json-sha" (marker anti deploy-viejo:
 *   body JSON `.sha === expectedSha` — regresión del incidente 2026-10-26) +
 *   home con marker "<html";
 * - parseArgs con --sha (fallback en smoke.mjs: $GITHUB_SHA).
 *
 * CHANGE_ID: 2026-11-01-tooling-infra
 */
"use strict";

/** Rutas públicas verificadas por el smoke (sin auth). */
const SMOKE_CHECKS = [
  { id: "health", path: "/api/health", kind: "json-sha" },
  { id: "home", path: "/", marker: "<html" },
];

const VALID_ENVS = ["prod", "preview"];
const DEFAULT_TIMEOUT_MS = 10_000;

/**
 * Parsea los argv del CLI.
 * @param {string[]} argv
 * @returns {{ env: string, baseUrl: string|null, timeoutMs: number, sha: string|null, out: string|null, help: boolean, errors: string[] }}
 */
function parseArgs(argv) {
  const errors = [];
  let env = "preview";
  let baseUrl = null;
  let timeoutMs = DEFAULT_TIMEOUT_MS;
  let sha = null;
  let out = null;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case "--env": {
        const value = argv[++i];
        if (!value || !VALID_ENVS.includes(value)) {
          errors.push(`--env inválido: "${value ?? ""}" (esperado: prod|preview)`);
        } else {
          env = value;
        }
        break;
      }
      case "--base-url": {
        const value = argv[++i];
        if (!value) {
          errors.push("--base-url requiere un valor");
        } else {
          baseUrl = value;
        }
        break;
      }
      case "--timeout": {
        const value = argv[++i];
        const parsed = Number(value);
        if (!value || !Number.isFinite(parsed) || parsed <= 0) {
          errors.push(`--timeout inválido: "${value ?? ""}" (esperado: ms > 0)`);
        } else {
          timeoutMs = parsed;
        }
        break;
      }
      case "--sha": {
        const value = argv[++i];
        if (!value) {
          errors.push("--sha requiere un valor");
        } else {
          sha = value;
        }
        break;
      }
      case "--out": {
        const value = argv[++i];
        if (!value) {
          errors.push("--out requiere un valor");
        } else {
          out = value;
        }
        break;
      }
      case "--help":
      case "-h":
        help = true;
        break;
      default:
        if (arg.startsWith("--")) {
          errors.push(`Flag desconocido: ${arg}`);
        }
    }
  }

  return { env, baseUrl, timeoutMs, sha, out, help, errors };
}

/**
 * Normaliza una base URL (sin trailing slash, protocolo requerido).
 * @param {string} url
 * @returns {{ ok: true, url: string } | { ok: false, error: string }}
 */
function normalizeBaseUrl(url) {
  if (!url || typeof url !== "string" || !url.trim()) {
    return { ok: false, error: "base-url vacía" };
  }
  const trimmed = url.trim().replace(/\/+$/, "");
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: `base-url inválida: ${url}` };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, error: `protocolo no soportado: ${parsed.protocol}` };
  }
  return { ok: true, url: trimmed };
}

/**
 * Evalúa el resultado de un check individual.
 * Soporta dos marcadores de "200 pero deploy/target viejo" (indetectables con
 * solo el status):
 * - `marker` (kind indefinido): el body debe contener el string;
 * - `kind: "json-sha"`: el body es JSON con `.sha` — si `input.expectedSha`
 *   está seteado, debe coincidir (sha null/distinto ⇒ FAIL = deploy viejo);
 *   sin expectedSha ⇒ solo se exige 2xx.
 * @param {{ id: string, path: string, status: number|null, ok: boolean, durationMs: number, kind?: string|null, marker?: string|null, body?: string|null, expectedSha?: string|null, error?: string|null }} input
 * @returns {{ id: string, path: string, pass: boolean, status: number|null, durationMs: number, sha: string|null, expectedSha: string|null, expectedMarker: string|null, markerMissing: boolean, shaMismatch: boolean, error: string|null }}
 */
function evaluateCheck(input) {
  const error = input.error ?? null;
  const kind = input.kind ?? null;
  const expectedMarker = input.marker ?? null;
  const expectedSha = input.expectedSha ?? null;
  const markerMissing = expectedMarker
    ? !(typeof input.body === "string" && input.body.includes(expectedMarker))
    : false;

  let sha = null;
  let shaMismatch = false;
  if (kind === "json-sha") {
    try {
      const parsed = typeof input.body === "string" ? JSON.parse(input.body) : input.body;
      if (parsed && typeof parsed.sha === "string") sha = parsed.sha;
    } catch {
      sha = null;
    }
    shaMismatch = expectedSha !== null && sha !== expectedSha;
  }

  const pass =
    input.ok === true &&
    input.status === 200 &&
    error === null &&
    !markerMissing &&
    !shaMismatch;
  return {
    id: input.id,
    path: input.path,
    pass,
    status: input.status ?? null,
    durationMs: Math.max(0, Math.round(input.durationMs || 0)),
    sha,
    expectedSha,
    expectedMarker,
    markerMissing,
    shaMismatch,
    error,
  };
}

/**
 * Resume resultados individuales.
 * @param {Array<ReturnType<typeof evaluateCheck>>} results
 */
function summarize(results) {
  const passed = results.filter((r) => r.pass).length;
  return {
    total: results.length,
    passed,
    failed: results.length - passed,
    results,
  };
}

/**
 * Exit code del CLI: 0 solo si todos los checks pasan.
 * @param {{ failed: number }} summary
 * @returns {0|1}
 */
function exitCodeFor(summary) {
  return summary.failed > 0 ? 1 : 0;
}

/**
 * Construye el reporte completo del smoke run.
 * @param {{ env: string, baseUrl: string, timeoutMs: number, results: Array<ReturnType<typeof evaluateCheck>>, startedAt: string, finishedAt: string }} input
 */
function buildReport(input) {
  const summary = summarize(input.results);
  return {
    tool: "smoke",
    env: input.env,
    baseUrl: input.baseUrl,
    timeoutMs: input.timeoutMs,
    startedAt: input.startedAt,
    finishedAt: input.finishedAt,
    exitCode: exitCodeFor(summary),
    ...summary,
  };
}

const HELP_TEXT = `Uso: node scripts/smoke.mjs [opciones]

Smoke HTTP sin auth contra un ambiente desplegado.

Flags:
  --env prod|preview     Ambiente (default: preview)
  --base-url <url>       Base URL (default: $SMOKE_BASE_URL|$NEXT_PUBLIC_BASE_URL|http://localhost:3000)
  --timeout <ms>         Timeout por request (default: ${DEFAULT_TIMEOUT_MS})
  --sha <sha>            SHA esperado del deploy (default: $GITHUB_SHA; sin ella solo se exige 2xx en health)
  --out <path>           Escribe el reporte JSON a un archivo además del stdout
  --help                 Muestra esta ayuda

Exit codes: 0 = todos los checks OK · 1 = al menos un check falló · 2 = error de uso/configuración`;

module.exports = {
  SMOKE_CHECKS,
  VALID_ENVS,
  DEFAULT_TIMEOUT_MS,
  parseArgs,
  normalizeBaseUrl,
  evaluateCheck,
  summarize,
  exitCodeFor,
  buildReport,
  HELP_TEXT,
};
