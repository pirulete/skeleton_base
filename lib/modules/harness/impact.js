/* eslint-disable @typescript-eslint/no-require-imports -- módulo CJS intencional */
/**
 * Impact Gates — clasificador PURO `paths → gates` (Fase 3.2).
 *
 * Sin IO: cero fs, cero child_process. La RESOLUCIÓN de paths (git o
 * change-map) vive en `validate.js` (`resolveImpactPaths`) — capa IO
 * separada, testeable en frío.
 *
 * Semántica:
 *   - Evaluación en orden estricto por path: shared-dep → riesgo HIGH →
 *     contrato API → UI → docs/tests → desconocido. El primer match decide.
 *   - Cualquier path en fila shared/HIGH/desconocido → `mode: "full"`
 *     (gates equivalentes a `--all`, sin `mutation`) y STOP: la causa queda
 *     en `reasons`.
 *   - Sin fila trigger → unión de las filas de cada path, `mode: "scoped"`.
 *   - Diff vacío → conservador = full (nunca 0 gates, nunca fallar).
 *
 * El resultado `full` se construye DESDE los registros importados
 * (`COMMAND_GATES`/`FLAG_TO_CHECK`) ⇒ sin drift posible contra `--all`.
 *
 * Puerto de educ-ate (cambio 2026-11-18-impact-gates-scoped-api).
 */
"use strict";

const { COMMAND_GATES, FLAG_TO_CHECK } = require("./gates.js");
const { isSharedDep } = require("./scope.js");
const riskRules = require("../../policy/risk-rules.js");

/** Gates core (los que siempre corren en un loop intermedio). */
const CORE_GATES = ["typecheck", "lint", "unit_tests"];

/** Todos los gates del registro salvo `mutation` (opt-in) — fuente única de "full". */
const ALL_GATE_IDS = COMMAND_GATES.map((g) => g.id).filter((id) => id !== "mutation");

/**
 * Checks de contenido baratos (fs, sin severidad workflow-dependent) que toda
 * fila scoped suma. Excluye a propósito artifact_completeness/evidence_check/
 * loop_metrics/coverage_check: son checks de ESTADO de workflow (post-flight)
 * o costosos (Jest) — exigirlos en un loop intermedio daría rojos falsos.
 */
const DOC_CHECKS = ["features_check", "docs_check", "file_size"];

// Filas shared/risk-high/unknown se resuelven aparte en classifyPath, con la
// precedencia shared > HIGH > api > ui > docs.
const CONTRACT_RE = /^(app\/api\/|lib\/api-docs\/|lib\/validations\/|tests\/api\/)/;
const UI_RE = /^(app\/|components\/|hooks\/|tests\/e2e\/)/;
const DOCS_RE = /\.md$|^(production_artifacts\/|tests\/(unit|fixtures|helpers)\/|scripts\/|\.agents\/|\.opencode\/)/;
// Solo código (excluye tests/ y *.md: un security-checklist.md o un spec de
// tests/api/auth no debe escalar a full sin motivo).
const CODE_RE = /^(app|components|hooks|scripts)\//;

/** Normalización de path git (patrón normalizePath de risk-rules.js). */
function normalizePath(p) {
  return String(p || "").replace(/\\/g, "/").replace(/^\.\//, "");
}

/**
 * @param {string} p path normalizado
 * @returns {{row: "shared"|"risk-high"|"api"|"ui"|"docs"|"unknown", reason: string}}
 */
function classifyPath(p) {
  const sharedReason = isSharedDep(p);
  if (sharedReason) {
    return { row: "shared", reason: `shared-dep: ${p} (${sharedReason}) → gates completos` };
  }
  if (CODE_RE.test(p) && riskRules.getFileRisk(p) === "HIGH") {
    return { row: "risk-high", reason: `riesgo HIGH: ${p} → gates completos (red risk-rules)` };
  }
  if (CONTRACT_RE.test(p)) {
    return { row: "api", reason: `contrato API: ${p} → api_tests` };
  }
  if (UI_RE.test(p)) {
    return { row: "ui", reason: `UI: ${p} → e2e_tests + build` };
  }
  if (DOCS_RE.test(p)) {
    return { row: "docs", reason: `docs/tests: ${p} → solo core` };
  }
  return { row: "unknown", reason: `sin regla para: ${p} → conservador: gates completos` };
}

/** Resultado conservador: gates equivalentes a `--all` (sin mutation). */
function fullResult(reasons) {
  return {
    gates: ALL_GATE_IDS,
    checks: Object.values(FLAG_TO_CHECK),
    reasons,
    mode: "full",
  };
}

/**
 * Clasifica un diff y devuelve los gates a correr.
 * @param {string[]} paths paths git (repo-relative; no requiere existencia en disco)
 * @returns {{gates: string[], checks: string[], reasons: string[], mode: "full"|"scoped"}}
 */
function computeImpactGates(paths) {
  const list = (Array.isArray(paths) ? paths : [])
    .filter((p) => typeof p === "string" && p.trim() !== "")
    .map(normalizePath);

  if (list.length === 0) {
    return fullResult(["diff vacío → conservador: gates completos (comportamiento actual)"]);
  }

  const classified = list.map((p) => classifyPath(p));
  // Filas trigger → full. Se evalúan TODOS los paths para el motivo, pero el
  // modo ya es full (short-circuit sobre la reducción).
  const triggers = classified.filter((c) => c.row === "shared" || c.row === "risk-high" || c.row === "unknown");
  if (triggers.length > 0) {
    return fullResult(triggers.map((c) => c.reason));
  }

  const wanted = new Set(CORE_GATES);
  for (const c of classified) {
    if (c.row === "api") wanted.add("api_tests");
    else if (c.row === "ui") {
      wanted.add("e2e_tests");
      wanted.add("build");
    }
    // docs → solo core (ya en wanted)
  }
  // Orden canónico: filtrado en orden del registro (no en orden del diff).
  return {
    gates: ALL_GATE_IDS.filter((id) => wanted.has(id)),
    checks: Object.values(FLAG_TO_CHECK).filter((c) => DOC_CHECKS.includes(c)),
    reasons: classified.map((c) => c.reason),
    mode: "scoped",
  };
}

/**
 * Unión deduplicada de los gates/checks pedidos con los del impacto
 * (siempre "más gates nunca menos": --quick, --api, etc. se conservan).
 * @param {string[]} gates
 * @param {string[]} checks
 * @param {{gates: string[], checks: string[]}} impact
 * @returns {{gates: string[], checks: string[]}}
 */
function unionWithImpact(gates, checks, impact) {
  // Set preserva el orden de inserción = misma salida que el append condicional
  // (primero los pedidos por flag, luego los del impacto, sin duplicados).
  const uniq = (a, b) => [
    ...new Set([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]),
  ];
  return { gates: uniq(gates, impact.gates), checks: uniq(checks, impact.checks) };
}

/**
 * Resumen multi-línea impreso por el harness (reasons visibles).
 * @param {{gates: string[], checks: string[], reasons: string[], mode: string}} impact
 * @param {string} [source] "auto base <ref>" | "change <id>" | ""
 * @returns {string}
 */
function formatImpactSummary(impact, source) {
  const header = `⚡ Impact gates (${impact.mode})${source ? ` [${source}]` : ""}`;
  const lines = (impact.reasons || []).map((r) => ` • ${r}`);
  lines.push(`   Gates: ${(impact.gates || []).join(", ")}`);
  lines.push(`   Checks: ${(impact.checks || []).join(", ")}`);
  return [header, ...lines].join("\n");
}

module.exports = {
  computeImpactGates,
  unionWithImpact,
  formatImpactSummary,
  CORE_GATES,
  DOC_CHECKS,
};
