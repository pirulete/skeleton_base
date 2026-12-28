/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Harness Validate — orquestador que reemplaza main() de validate-harness.js.
 * Portado desde StreetMove y adaptado al skeleton (header genérico, sin dominio StreetMove).
 * Ejecuta gates y checks de forma programática, retorna ValidationSummary.
 * CJS para compatibilidad con Jest y harness.
 */
"use strict";

const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const { COMMAND_GATES, FLAG_TO_GATE, FLAG_TO_CHECK } = require("./gates.js");
const { runGateCommand } = require("./runner.js");
const { createSession, executeGateSequence } = require("./checkpoint.js");
const { computeImpactGates, unionWithImpact, formatImpactSummary } = require("./impact.js");
const { readStatus, writeStatus } = require("./status.js");
const { selectArtifactEntry, deriveCompletionClaimFromRun } = require("./evidence.js");
const { checkFeaturesFiles } = require("./checks/features.js");
const { checkMigrations, checkSnapshots } = require("./checks/migrations.js");
const { checkArtifacts } = require("./checks/artifacts.js");
const { runCoverageCheck } = require("./checks/coverage.js");
// Checks de estado (fs/git) + getChangedFiles: extraídos de este archivo para
// mantenerlo bajo el límite de 500 líneas del gate --file-size (Fase 3.2).
const {
  getChangedFiles,
  checkDocs,
  checkSecurityHeaders,
  checkLoopMetrics,
  checkFileSizes,
  checkEvidenceManifest,
  checkRiskPolicy,
} = require("./checks/local.js");
const riskRules = require("../../policy/risk-rules.js");

const PROJECT_ROOT = path.resolve(__dirname, "..", "..", "..");
const VALIDATION_DIR = path.join(PROJECT_ROOT, ".validation");
const EVIDENCE_FILE = path.join(VALIDATION_DIR, "evidence.json");
const ARTIFACTS_DIR = path.join(PROJECT_ROOT, "production_artifacts");

/**
 * Resuelve los paths de la matriz de impacto — ÚNICA capa IO (Fase 3.2).
 * Nunca lanza: cualquier problema degrada a warning + diff vacío ⇒ full.
 * @param {string} impactArg "" | "auto" | change_id
 * @param {string} [riskBaseRef]
 * @returns {{paths: string[], source: string, warning: string|null}}
 */
/**
 * Base del diff para `--impact auto`: la pedida por `--risk-base-ref` si se
 * dio; si no, la primera existente de la cadena `origin/main` → `main`.
 * Sin ninguna → null (el caller degrada con warning).
 *
 * Motivo (Fase 4, 2026-12-27): este repo trabaja SIN remoto — con el default
 * fijo en `origin/main`, `git rev-parse` fallaba y `--impact auto` siempre
 * degradaba a "diff vacío → gates completos", dejando el flag inútil.
 * Justificación (N3): los refs vienen del flag del dev/CI (`--risk-base-ref`)
 * o de esta cadena fija; se interpolan en un comando git de solo lectura del
 * harness local de confianza.
 * @param {string} [riskBaseRef]
 * @returns {string|null}
 */
function resolveBaseRef(riskBaseRef) {
  const candidates = riskBaseRef ? [riskBaseRef] : ["origin/main", "main"];
  for (const ref of candidates) {
    try {
      // nosemgrep: javascript.lang.security.detect-child-process.detect-child-process
      execSync(`git rev-parse --verify --quiet ${ref}`, {
        cwd: PROJECT_ROOT,
        stdio: ["pipe", "pipe", "pipe"],
      });
      return ref;
    } catch {
      // siguiente candidato
    }
  }
  return null;
}

function resolveImpactPaths(impactArg, riskBaseRef) {
  if (!impactArg) {
    return { paths: [], source: "", warning: "--impact sin valor → gates completos (conservador)" };
  }

  if (impactArg === "auto") {
    const ref = resolveBaseRef(riskBaseRef);
    if (!ref) {
      return {
        paths: [],
        source: "auto",
        warning: "sin base de diff (no existen origin/main ni main) → gates completos (conservador)",
      };
    }
    const paths = getChangedFiles(ref);
    const source = `auto base ${ref}`;
    if (paths.length === 0) {
      // git inexistente/base ilegible ya devuelve [] (catch de getChangedFiles).
      return { paths, source, warning: "diff vacío o base ilegible → gates completos (conservador)" };
    }
    return { paths, source, warning: null };
  }

  // change_id → production_artifacts/<id>/change-map.md. El parser vive en
  // change-map.js (puro). Cualquier problema degrada a warning + diff vacío
  // ⇒ full (fail-closed: nunca 0 gates por un change-map ilegible).
  try {
    const changeMapPath = path.join(ARTIFACTS_DIR, impactArg, "change-map.md");
    const { parseOwnedFiles } = require("./change-map.js");
    const paths = parseOwnedFiles(fs.readFileSync(changeMapPath, "utf8"));
    if (paths.length === 0) {
      return {
        paths: [],
        source: `change ${impactArg}`,
        warning: `change-map sin paths owned entre backticks → gates completos (conservador)`,
      };
    }
    return { paths, source: `change ${impactArg}`, warning: null };
  } catch (err) {
    // Nunca stack: el harness es validación, no emisor.
    const msg = err && err.message ? err.message : String(err);
    return {
      paths: [],
      source: `change ${impactArg}`,
      warning: `change-map ilegible/inexistente: ${msg} → gates completos (conservador)`,
    };
  }
}

/**
 * Parsea argumentsos CLI en RunOptions.
 * @param {string[]} args
 * @returns {RunOptions}
 */
function parseArgs(args) {
  const runAll = args.includes("--all") || args.length === 0;
  const fix = args.includes("--fix");

  const gates = [];
  const checks = [];

  if (runAll) {
    // `mutation` es opt-in: NO corre en --all (30-60 min por run) salvo
    // --mutation explícito; el auto-trigger de HIGH risk lo añade igual
    // antes de ejecutar (ver más abajo).
    const includeMutation = args.includes("--mutation");
    gates.push(...COMMAND_GATES.map(g => g.id).filter((id) => id !== "mutation" || includeMutation));
    checks.push(...Object.values(FLAG_TO_CHECK));
  } else {
    for (const [flag, gateId] of Object.entries(FLAG_TO_GATE)) {
      if (args.includes(flag)) gates.push(gateId);
    }
    for (const [flag, checkId] of Object.entries(FLAG_TO_CHECK)) {
      if (args.includes(flag)) checks.push(checkId);
    }
  }

  // --status is special: just read and exit
  const statusOnly = args.includes("--status");

  // --risk-base-ref
  const riskIdx = args.indexOf("--risk-base-ref");
  const riskBaseRef = riskIdx >= 0 && args[riskIdx + 1] ? args[riskIdx + 1] : undefined;

  // --fix
  if (args.includes("--fix")) {
    // handled in runHarnessValidation
  }

  // --resume (Fase 3.1): reusa los gates cacheables del checkpoint si el
  // estado de código no cambió desde la corrida previa.
  const resume = args.includes("--resume");

  // --retry-failed (Fase 3.3): además del resume (se IMPLICA), los gates de
  // Playwright en FAIL del checkpoint re-ejecutan SOLO los tests fallidos vía
  // --last-failed (sidecar .validation/last-run-{api,e2e}.json sellado con el
  // stateHash; cualquier duda → suite completa).
  const retryFailed = args.includes("--retry-failed");

  // --impact [auto] (Fase 3.2): sin el flag → undefined y CERO cambio de
  // comportamiento; con `auto` reduce los gates según la matriz de impacto.
  // `--all` gana (la rama runAll ignora impact).
  const impactIdx = args.indexOf("--impact");
  const impact =
    impactIdx >= 0 && args[impactIdx + 1] && !args[impactIdx + 1].startsWith("--")
      ? args[impactIdx + 1]
      : impactIdx >= 0
        ? ""
        : undefined;

  return { runAll, statusOnly, gates, checks, fix, riskBaseRef, resume: resume || retryFailed, retryFailed, impact };
}

/**
 * @typedef {Object} RunOptions
 * @property {boolean} runAll
 * @property {boolean} statusOnly
 * @property {string[]} gates - Gate IDs a ejecutar
 * @property {string[]} checks - Check names a ejecutar
 * @property {boolean} fix - Ejecutar eslint --fix antes
 * @property {string} [riskBaseRef]
 * @property {boolean} [resume] - reusar gates cacheables del checkpoint (Fase 3.1)
 * @property {boolean} [retryFailed] - re-ejecutar gates Playwright en FAIL con --last-failed (implica resume; Fase 3.3)
 */

/**
 * Ejecuta el harness completo y retorna el resultado.
 * @param {RunOptions} options
 * @returns {Promise<object>} ValidationSummary
 */
async function runHarnessValidation(options) {
  // --status: solo leer
  if (options.statusOnly) {
    const status = readStatus(VALIDATION_DIR);
    return { success: status.status === "pass", status, skipWrite: true };
  }

  // Auto-fix
  if (options.fix) {
    process.stdout.write("  🛠️  Running eslint --fix...\n");
    const fixRes = await runGateCommand("pnpm run lint --fix", 60_000);
    if (fixRes.exitCode === 0 && !fixRes.killed) {
      process.stdout.write("  ✅ eslint --fix completed\n");
    } else {
      const msg = (fixRes.stdout + fixRes.stderr).trim().split("\n").slice(-5).join("\n");
      process.stdout.write(`  ⚠️  eslint --fix had issues (non-blocking):\n      ${msg}\n`);
    }
  }

  // --impact (Fase 3.2): reducir gates según la matriz — solo SIN --all (la
  // rama runAll gana). Se aplica ANTES de gateObjs: todo el run ve la unión.
  if (options.impact !== undefined && !options.runAll) {
    const resolved = resolveImpactPaths(options.impact, options.riskBaseRef);
    const impact = computeImpactGates(resolved.paths);
    if (resolved.warning) process.stdout.write(`  ⚠ impact: ${resolved.warning}\n`);
    const u = unionWithImpact(options.gates, options.checks, impact);
    options.gates = u.gates;
    options.checks = u.checks;
    process.stdout.write(formatImpactSummary(impact, resolved.source) + "\n");
  }

  // Header
  const gateObjs = COMMAND_GATES.filter(g => options.gates.includes(g.id));

  // Compute risk UNA vez, antes de ejecutar (se reutiliza para el auto-trigger
  // y para la evidencia del cierre).
  const changedFiles = getChangedFiles(options.riskBaseRef);
  const riskInfo = riskRules.getMaxRisk(changedFiles);

  // Auto-trigger: diff de riesgo HIGH → añadir el gate `mutation` ANTES del
  // loop de ejecución. (El bloque heredado de StreetMove estaba DESPUÉS del
  // loop: pusheaba un gate que nunca corría y ensuciaba la evidencia.)
  if (options.checks.includes("risk_policy") && riskInfo.risk === "HIGH" && !gateObjs.some(g => g.id === "mutation")) {
    const mutationGate = COMMAND_GATES.find(g => g.id === "mutation");
    if (mutationGate) {
      gateObjs.push(mutationGate);
      process.stdout.write("  ⚡ HIGH risk detected — auto-adding mutation testing gate\n");
    }
  }

  const checkLabels = options.checks.map(c => {
    const map = { features_check: "FEATURES.md", migrations_check: "Migration journal", snapshot_check: "Snapshot consistency", docs_check: "Documentation", artifact_completeness: "Artifact completeness", security_check: "Security headers", file_size: "File size", evidence_check: "Evidence manifest", risk_policy: "Risk policy", coverage_check: "Coverage regression", loop_metrics: "Loop metrics" };
    return map[c] || c;
  });
  process.stdout.write("\n🔍 Validation Harness\n");
  process.stdout.write(`  Gates to run: ${gateObjs.length + options.checks.length}\n`);
  process.stdout.write(`  Extra checks: ${checkLabels.length > 0 ? checkLabels.join(", ") : "none"}\n`);
  process.stdout.write("\n");

  // Fase 3.1: sesión de checkpoint — tras CADA gate se persiste el progreso
  // (atómico) y `--resume` reusa los gates cacheables si el código no cambió.
  // Sin flag el comportamiento es idéntico al previo (fail-closed: solo que
  // ahora también queda el checkpoint para la próxima corrida).
  const session = createSession({
    validationDir: VALIDATION_DIR,
    projectRoot: PROJECT_ROOT,
    resume: options.resume === true,
    changedFiles,
  });

  // Execute command gates (secuencia checkpointeada)
  const seq = await executeGateSequence({
    gateObjs,
    validationDir: VALIDATION_DIR,
    session,
    retryFailed: options.retryFailed === true,
  });
  const results = seq.results;
  const gateResultsMeta = seq.gateResultsMeta;
  let passed = seq.passed;
  let failed = seq.failed;
  let warnings = seq.warnings;
  const failedGates = seq.failedGates;
  const warningGates = seq.warningGates;

  // Execute extra checks
  if (options.checks.includes("features_check")) {
    const featResult = checkFeaturesFiles(PROJECT_ROOT);
    results["features_check"] = featResult.passed ? "pass" : "fail";
    if (featResult.passed) { passed++; } else { warnings++; warningGates.push({ id: "features_check", label: "FEATURES.md", output: featResult.output }); }
  }

  if (options.checks.includes("migrations_check")) {
    const migResult = checkMigrations(PROJECT_ROOT);
    results["migrations_check"] = migResult.passed ? "pass" : "fail";
    if (migResult.passed) { passed++; } else { failed++; failedGates.push({ id: "migrations_check", label: "Migration journal", output: migResult.output }); }
  }

  if (options.checks.includes("snapshot_check")) {
    const snapResult = checkSnapshots(PROJECT_ROOT);
    results["snapshot_check"] = snapResult.passed ? "pass" : "warning";
    if (snapResult.passed) { passed++; } else { warnings++; warningGates.push({ id: "snapshot_check", label: "Snapshot consistency", output: snapResult.output }); }
  }

  if (options.checks.includes("docs_check")) {
    const docsResult = checkDocs(PROJECT_ROOT);
    results["docs_check"] = docsResult.passed ? "pass" : (docsResult.errors?.length > 0 ? "fail" : "warning");
    if (docsResult.passed) {
      passed++;
      if (docsResult.warnings?.length > 0) { warnings += docsResult.warnings.length; warningGates.push({ id: "docs_check", label: "Documentation (warnings)", output: docsResult.output }); }
    } else {
      if (docsResult.errors?.length > 0) { failed++; failedGates.push({ id: "docs_check", label: "Documentation", output: docsResult.output }); }
      if (docsResult.warnings?.length > 0) { warnings++; warningGates.push({ id: "docs_check", label: "Documentation (warnings)", output: docsResult.output }); }
    }
  }

  if (options.checks.includes("artifact_completeness")) {
    const artResult = checkArtifacts(PROJECT_ROOT);
    results["artifact_completeness"] = artResult.passed ? "pass" : "fail";
    // Flip (2026-11-09): warnings++ -> failed++. Precondición cumplida: los 6
    // commands de workflow (.opencode/commands/*.md) documentan ahora la
    // generación de 90-metrics.json + 91-gate-results.json + evidence-manifest.json,
    // y el "orden crítico" de escribirlos ANTES del --all. Sin flip, el gate
    // detectaba el faltante pero no bloqueaba (falso positive disfrazado de warning).
    if (artResult.passed) { passed++; } else { failed++; failedGates.push({ id: "artifact_completeness", label: "Artifact completeness", output: artResult.output }); }
  }

  if (options.checks.includes("security_check")) {
    const secResult = checkSecurityHeaders(PROJECT_ROOT);
    results["security_check"] = secResult.passed ? "pass" : "fail";
    if (secResult.passed) { passed++; } else { warnings++; warningGates.push({ id: "security_check", label: "Security headers", output: secResult.output }); }
  }

  if (options.checks.includes("evidence_check")) {
    const evResult = checkEvidenceManifest();
    results["evidence_check"] = evResult.passed ? "pass" : "fail";
    if (evResult.passed) { passed++; } else { failed++; failedGates.push({ id: "evidence_check", label: "Evidence manifest", output: evResult.output }); }
  }

  if (options.checks.includes("risk_policy")) {
    const rpResult = checkRiskPolicy(options.riskBaseRef);
    results["risk_policy"] = rpResult.passed ? "pass" : "fail";
    if (rpResult.passed) { passed++; } else { failed++; failedGates.push({ id: "risk_policy", label: "Risk policy", output: rpResult.output }); }
  }

  if (options.checks.includes("coverage_check")) {
    // Coverage requires async jest run — keep inline for now
    const covResult = await runCoverageCheck();
    results["coverage_check"] = covResult.passed ? "pass" : "fail";
    if (covResult.passed) { passed++; } else { failed++; failedGates.push({ id: "coverage_check", label: "Coverage regression", output: covResult.output }); }
  }

  if (options.checks.includes("loop_metrics")) {
    const lmResult = checkLoopMetrics();
    results["loop_metrics"] = lmResult.passed ? "pass" : "fail";
    if (lmResult.passed) { passed++; }
    else { failed++; failedGates.push({ id: "loop_metrics", label: "Loop metrics (rework rate)", output: lmResult.output }); }
  }

  if (options.checks.includes("file_size")) {
    const fsResult = checkFileSizes(PROJECT_ROOT);
    results["file_size"] = fsResult.passed ? "pass" : "warning";
    if (fsResult.passed) { passed++; } else { warnings++; warningGates.push({ id: "file_size", label: "File size", output: fsResult.output }); }
  }

  // Compute overall
  const overallStatus = failed === 0 ? "pass" : "fail";

  // Compute risk and evidence (changedFiles/riskInfo ya calculados arriba)
  const sha = (() => { try { return execSync("git rev-parse HEAD", { cwd: PROJECT_ROOT, encoding: "utf-8", stdio: ["pipe", "pipe", "pipe"] }).trim(); } catch { return null; } })();
  const env = process.env.CI ? "ci" : "local";

  const gatesRun = {};
  for (const gate of gateObjs) {
    const r = results[gate.id];
    gatesRun[gate.id] = { status: r === "pass" ? "pass" : r === "warning" ? "warning" : "fail", command: gateResultsMeta[gate.id]?.command ?? gate.cmd, exitCode: gateResultsMeta[gate.id]?.exitCode ?? null, durationMs: gateResultsMeta[gate.id]?.durationMs ?? null, testCount: gateResultsMeta[gate.id]?.testCount ?? null, testDelta: gateResultsMeta[gate.id]?.testDelta ?? null, cached: Boolean(seq.cachedGates[gate.id]) };
  }
  for (const id of ["features_check", "migrations_check", "snapshot_check", "docs_check", "artifact_completeness", "security_check", "file_size", "evidence_check", "risk_policy", "coverage_check", "loop_metrics"]) {
    if (results[id]) {
      gatesRun[id] = { status: results[id] === "warning" ? "warning" : results[id], command: null, exitCode: null, durationMs: null };
    }
  }

  const evidence = { timestamp: new Date().toISOString(), sha, env, riskLevel: riskInfo.risk, most_sensitive_file: riskInfo.most_sensitive_file, completionClaim: deriveCompletionClaimFromRun(gatesRun, riskInfo.risk, selectArtifactEntry(ARTIFACTS_DIR).entry, ARTIFACTS_DIR), gatesRun };

  // Write status (only on complete runs)
  const isCompleteRun = options.runAll || process.env.CI;
  if (isCompleteRun) {
    fs.mkdirSync(VALIDATION_DIR, { recursive: true });
    fs.writeFileSync(EVIDENCE_FILE, JSON.stringify(evidence, null, 2) + "\n");
    const status = {
      status: overallStatus, last_validated: new Date().toISOString(), gates_passed: passed, gates_failed: failed, gates_warning: warnings,
      failed_gates: failedGates.map(g => g.id), warning_gates: warningGates.map(g => g.id), risk_level: riskInfo.risk,
      gates_run: Object.keys(gatesRun).filter(id => gatesRun[id].status !== "not-run"), test_coverage_delta: gateResultsMeta.unit_tests?.testDelta ?? null,
      message: failed === 0 && warnings === 0 ? `✅ All ${passed} gates passed.` : failed === 0 && warnings > 0 ? `⚠️ All ${passed} gates passed, ${warnings} warning(s): ${warningGates.map(g => `[${g.id}] ${g.label}`).join(", ")}` : `❌ ${failed} gate(s) failed, ${warnings} warning(s): ${failedGates.map(g => `[${g.id}] ${g.label}`).join(", ")}. Run /validate for details.`,
    };
    writeStatus(VALIDATION_DIR, status);
  } else {
    process.stdout.write("  ⏭️  Corrida parcial — evidence.json/status.json no actualizados (se preserva la corrida completa previa)\n");
  }

  // Print summary
  printSummary(passed, failed, warnings, failedGates, warningGates);

  return {
    success: failed === 0,
    overallStatus,
    passed, failed, warnings,
    failedGates, warningGates,
    results, gateResultsMeta,
    riskLevel: riskInfo.risk,
    evidence,
    isCompleteRun,
  };
}

// ── Summary printer ────────────────────────────────────────────────────────

function printSummary(passed, failed, warnings, failedGates, warningGates) {
  process.stdout.write("\n");
  process.stdout.write("  " + "─".repeat(50) + "\n");
  process.stdout.write(`  📋 Results: ${passed} passed, ${failed} failed, ${warnings} warnings\n`);
  process.stdout.write(`  Status: ${failed === 0 ? "✅ PASS" : "❌ FAIL"}\n`);
  if (failedGates.length > 0) {
    process.stdout.write("\n  ⛔ Failed gates (blocking):\n");
    for (const g of failedGates) {
      process.stdout.write(`    [${g.id}] ${g.label}:\n`);
      process.stdout.write(`      ${g.output.split("\n").slice(0, 5).join("\n      ")}\n`);
    }
  }
  if (warningGates.length > 0) {
    process.stdout.write("\n  ⚠️  Warnings (non-blocking):\n");
    for (const g of warningGates) {
      process.stdout.write(`    [${g.id}] ${g.label}:\n`);
      process.stdout.write(`      ${g.output.split("\n").slice(0, 5).join("\n      ")}\n`);
    }
  }
  process.stdout.write("  " + "─".repeat(50) + "\n");
  process.stdout.write("\n");
}

module.exports = { runHarnessValidation, parseArgs, resolveImpactPaths, printSummary };