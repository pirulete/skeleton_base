#!/usr/bin/env node
/**
 * sentry-triage.js
 *
 * Triage de producción → dev (Loop Engineering Gap 3, port de
 * StreetMove/scripts/sentry-triage.js adaptado a las convenciones del skeleton).
 *
 * Consulta los issues abiertos (no resueltos) del proyecto en Sentry y genera
 * un reporte accionable con severidad, ruta afectada, ocurrencias y el perfil
 * sugerido de arreglo (@auth-security / @app-engineer / @admin-engineer /
 * @db-engineer según el módulo de la ruta).
 *
 * Adaptaciones respecto a StreetMove:
 *   - Solo fuente Sentry (sin Vercel): el skeleton no documenta VERCEL_TOKEN
 *     en .env.example; agregar una segunda fuente es una iteración futura.
 *   - Reporte a stdout por defecto; SOLO escribe artifacts si se pasa `--out`
 *     (para no ensuciar production_artifacts/ en cada corrida).
 *   - Sin defaults de org/project: el skeleton es whitelabel, los tres vars
 *     (SENTRY_AUTH_TOKEN/SENTRY_ORG/SENTRY_PROJECT) son obligatorios.
 *
 * Uso:
 *   node scripts/sentry-triage.js [--days 7] [--limit 20] [--out [dir]] [--json]
 *
 * Env (ya documentadas en .env.example):
 *   SENTRY_AUTH_TOKEN  requerido — token de org con scope `event:read`
 *   SENTRY_ORG         requerido
 *   SENTRY_PROJECT     requerido
 *
 * Exit codes:
 *   0  OK (reporte generado o sin issues)
 *   1  Error de configuración (faltan env vars o argumentos inválidos)
 *   2  Error de la API de Sentry
 */

/* eslint-disable @typescript-eslint/no-require-imports -- script CJS intencional */
"use strict";

const fs = require("fs");
const path = require("path");

const SENTRY_API = "https://sentry.io/api/0";
const TIMEOUT_MS = 15_000;

const HELP = `Usage: node scripts/sentry-triage.js [opciones]

Consulta los issues no resueltos de Sentry y imprime un triaje accionable
(severidad, ruta, ocurrencias y perfil sugerido de arreglo).

Opciones:
  --days <n>        Ventana de días del filtro y del statsPeriod (default 7)
  --limit <n>       Máx issues a reportar (default 20)
  --out [dir]       Además de imprimir en stdout, escribe problems-triage.md
                    en <dir> (default: production_artifacts/YYYY-MM-DD)
  --json            Reporte estructurado JSON en stdout (progreso a stderr)
  --help, -h        Muestra esta ayuda

Env:
  SENTRY_AUTH_TOKEN   requerido — token de org (scope: event:read)
  SENTRY_ORG          requerido
  SENTRY_PROJECT      requerido

Exit codes:
  0  OK   1  error de configuración   2  error de la API de Sentry
`;

// ── Lógica pura (testeable, sin red) ────────────────────────────────────────

// Clasifica el error por el módulo del endpoint/ruta para sugerir el agente
// que debe arreglarlo (matriz rol→capacidad del skeleton: AGENTS.md).
function suggestProfile(route) {
  if (!route) return "unknown";
  const r = String(route);
  if (/\/api\/admin\//.test(r)) return "admin-engineer";
  if (/\/api\/auth\//.test(r) || r.includes("auth")) return "auth-security";
  if (/\/api\/cron\//.test(r) || r.includes("cron") || r.includes("webhook")) return "db-engineer";
  return "app-engineer";
}

// Severidad por nivel del issue y frecuencia (ocurrencias)
function classifySeverity(issue) {
  const level = (issue && issue.level) || "error";
  const count = Number((issue && issue.count) || 0);
  if (level === "fatal") return "critical";
  if (level === "error" && count >= 100) return "high";
  if (level === "error" && count >= 10) return "medium";
  return "low";
}

// El culprit suele ser "file in function"; el title puede contener la URL
function extractRoute(issue) {
  if (!issue) return "";
  return issue.culprit || issue.title || "";
}

// statsPeriod que acepta la API de Sentry: `24h` o `Nd` (p.ej. `7d`)
function statsPeriodFor(days) {
  const n = Number(days);
  if (!Number.isFinite(n) || n < 1) return "24h";
  if (n <= 1) return "24h";
  return `${Math.floor(n)}d`;
}

/**
 * Filtra, ordena y limita los issues crudos de la API de Sentry.
 * - Descarta lo que caiga fuera de la ventana `--days` (usando lastSeen);
 *   un issue sin lastSeen utilizable se conserva (no se puede probar que es viejo).
 * - Ordena por frecuencia (count desc) y corta en `limit`.
 * - Nunca lanza: un payload no-array → [].
 *
 * @param {unknown} data  cuerpo JSON de la API (array de issues)
 * @param {{ days?: number, limit?: number, refDate?: string|Date }} [opts]
 * @returns {Array<Record<string, unknown>>}
 */
function parseIssues(data, opts = {}) {
  if (!Array.isArray(data)) return [];
  const days = Number.isFinite(Number(opts.days)) ? Number(opts.days) : 7;
  const limit = Number.isFinite(Number(opts.limit)) ? Number(opts.limit) : 20;
  const ref = opts.refDate ? new Date(opts.refDate) : new Date();
  const refMs = Number.isNaN(ref.getTime()) ? Date.now() : ref.getTime();
  const cutoff = refMs - days * 86_400_000;

  const inWindow = data.filter((issue) => {
    if (!issue || typeof issue !== "object") return false;
    const lastSeen = issue.lastSeen ? Date.parse(String(issue.lastSeen)) : NaN;
    if (Number.isNaN(lastSeen)) return true; // sin lastSeen → se conserva
    return lastSeen >= cutoff;
  });

  inWindow.sort((a, b) => Number(b.count || 0) - Number(a.count || 0));
  return inWindow.slice(0, Math.max(0, limit));
}

// Escapa pipes para que el issue no rompa la tabla markdown
function mdCell(value) {
  return String(value == null ? "" : value).replace(/\|/g, "\\|");
}

/**
 * Reporte markdown accionable (tabla + acción recomendada).
 * @param {Array<Record<string, unknown>>} issues
 * @param {{ generatedAt?: string }} [opts]
 */
function formatReport(issues, opts = {}) {
  const generatedAt = opts.generatedAt || new Date().toISOString();
  const list = Array.isArray(issues) ? issues : [];
  const lines = [
    `# Problems Triage — Producción (Sentry)`,
    ``,
    `> **Generado:** ${generatedAt}`,
    `> **Fuente:** Sentry issues no resueltos (Loop Engineering Gap 3)`,
    ``,
    `## Issues de Sentry (no resueltos, ordenados por frecuencia)`,
    ``,
  ];

  if (list.length === 0) {
    lines.push("Sin issues no resueltos en la ventana consultada. 🎉");
  } else {
    lines.push(`| Severidad | Issue | Ruta | Ocurrencias | Perfil sugerido |`);
    lines.push(`|-----------|-------|------|-------------|-----------------|`);
    for (const issue of list) {
      const title = mdCell(issue.title || issue.shortId || issue.id || "?");
      const route = mdCell(extractRoute(issue));
      lines.push(
        `| ${classifySeverity(issue)} | ${title} | \`${route}\` | ${mdCell(issue.count || "?")} | ${suggestProfile(extractRoute(issue))} |`,
      );
    }
  }

  lines.push(``);
  lines.push(`## Acción recomendada`);
  lines.push(``);
  lines.push(
    `Revisa los issues de severidad **critical/high** y crea tasks por perfil ` +
      `(@auth-security para auth, @app-engineer para dashboard/público, ` +
      `@admin-engineer para back-office, @db-engineer para cron/webhooks).`,
  );
  lines.push(`Luego ejecuta \`/fix-problems\` con el alcance indicado.`);
  return lines.join("\n");
}

// Forma estructurada para `--json` (sin markdown)
function buildJsonReport(issues, opts = {}) {
  const list = Array.isArray(issues) ? issues : [];
  return {
    generatedAt: opts.generatedAt || new Date().toISOString(),
    total: list.length,
    issues: list.map((issue) => {
      const route = extractRoute(issue);
      return {
        id: issue.id != null ? String(issue.id) : null,
        shortId: issue.shortId != null ? String(issue.shortId) : null,
        title: issue.title != null ? String(issue.title) : null,
        route: route || null,
        severity: classifySeverity(issue),
        count: Number(issue.count || 0),
        level: issue.level != null ? String(issue.level) : null,
        lastSeen: issue.lastSeen != null ? String(issue.lastSeen) : null,
        permalink: issue.permalink != null ? String(issue.permalink) : null,
        suggestedProfile: suggestProfile(route),
      };
    }),
  };
}

// `--out` acepta valor opcional: `--out` (default) o `--out <dir>`
function parseArgs(argv) {
  const args = { days: 7, limit: 20, out: false, json: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = argv[i + 1];
    switch (k) {
      case "--days":
        args.days = Number(v);
        i++;
        break;
      case "--limit":
        args.limit = Number(v);
        i++;
        break;
      case "--out":
        if (v !== undefined && !v.startsWith("--")) {
          args.out = v;
          i++;
        } else {
          args.out = true; // presente sin dir → production_artifacts/<hoy>
        }
        break;
      case "--json":
        args.json = true;
        break;
      case "--help":
      case "-h":
        args.help = true;
        break;
      default:
        break;
    }
  }
  return args;
}

function todaySlug() {
  return new Date().toISOString().slice(0, 10);
}

// ── API: Sentry (fetch nativo, sin dependencias) ────────────────────────────
async function fetchSentryIssues({ org, project, token, days, limit, fetchImpl }) {
  const doFetch = fetchImpl || fetch;
  const url =
    `${SENTRY_API}/projects/${encodeURIComponent(org)}/${encodeURIComponent(project)}/issues/` +
    `?query=is:unresolved&sort=freq&limit=${Math.max(0, Number(limit) || 20)}` +
    `&statsPeriod=${encodeURIComponent(statsPeriodFor(days))}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await doFetch(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new Error(`Sentry API ${res.status}: ${res.statusText}`);
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

// ── CLI ─────────────────────────────────────────────────────────────────────
function missingEnv(env) {
  const required = ["SENTRY_AUTH_TOKEN", "SENTRY_ORG", "SENTRY_PROJECT"];
  return required.filter((name) => !env[name]);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(HELP);
    process.exit(0);
  }

  // Configuración honesta: sin los tres vars no hay triaje posible (exit 1)
  const missing = missingEnv(process.env);
  if (missing.length > 0) {
    console.error(
      `❌  Faltan variables de entorno: ${missing.join(", ")}.\n` +
        `    Definirlas en .env.local (ver .env.example) o exportarlas antes de correr el script.`,
    );
    process.exit(1);
  }

  if (!Number.isFinite(args.days) || args.days < 1 || !Number.isFinite(args.limit) || args.limit < 1) {
    console.error("❌  Argumentos inválidos: --days y --limit deben ser números >= 1.");
    process.exit(1);
  }

  const { SENTRY_AUTH_TOKEN: token, SENTRY_ORG: org, SENTRY_PROJECT: project } = process.env;

  let rawIssues;
  try {
    rawIssues = await fetchSentryIssues({
      org,
      project,
      token,
      days: args.days,
      limit: args.limit,
    });
    console.error(`✅  Sentry: ${rawIssues.length} issues no resueltos (statsPeriod=${statsPeriodFor(args.days)})`);
  } catch (err) {
    console.error(`❌  Error consultando Sentry: ${err.message}`);
    process.exit(2);
  }

  const issues = parseIssues(rawIssues, { days: args.days, limit: args.limit });
  const generatedAt = new Date().toISOString();

  // Reporte a stdout (markdown por defecto, JSON con --json); progreso a stderr
  // para que `--json` sea parseable con un pipe.
  if (args.json) {
    console.log(JSON.stringify(buildJsonReport(issues, { generatedAt }), null, 2));
  } else {
    console.log(formatReport(issues, { generatedAt }));
  }

  // Artifact SOLO si se pidió --out (no ensuciar production_artifacts/ por defecto)
  if (args.out) {
    const outDir =
      typeof args.out === "string"
        ? path.resolve(args.out)
        : path.join(process.cwd(), "production_artifacts", todaySlug());
    fs.mkdirSync(outDir, { recursive: true });
    const outFile = path.join(outDir, "problems-triage.md");
    fs.writeFileSync(outFile, formatReport(issues, { generatedAt }) + "\n");
    console.error(`📝  Triaje escrito: ${outFile}`);
  }

  process.exit(0);
}

if (require.main === module) {
  main();
}

module.exports = {
  suggestProfile,
  classifySeverity,
  extractRoute,
  statsPeriodFor,
  parseIssues,
  formatReport,
  buildJsonReport,
  parseArgs,
  missingEnv,
  fetchSentryIssues,
};
