/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Harness Checks locales — checks de estado puros (fs/git) extraídos de
 * `validate.js` (Fase 3.2/higiene: el orquestador queda por debajo de 500
 * líneas, límite del gate `--file-size`).
 *
 * Incluye también `getChangedFiles` (capa IO de git compartida por el risk
 * policy y la matriz de impacto). CJS para compatibilidad con Jest y harness.
 */
"use strict";

const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const {
  latestEvidenceEntry,
  readEvidenceManifest,
  deriveCompletionClaim,
  resolveGateId,
} = require("../evidence.js");
const riskRules = require("../../../policy/risk-rules.js");

// 4 niveles desde lib/modules/harness/checks → raíz del proyecto.
const PROJECT_ROOT = path.resolve(__dirname, "..", "..", "..", "..");
const VALIDATION_DIR = path.join(PROJECT_ROOT, ".validation");
const EVIDENCE_FILE = path.join(VALIDATION_DIR, "evidence.json");
const ARTIFACTS_DIR = path.join(PROJECT_ROOT, "production_artifacts");

function getChangedFiles(baseRef) {
  const ref = baseRef || "origin/main";
  try {
    // Justificación (N3): `ref` no viene de la red ni de input de usuario — lo
    // provee el flag `--risk-base-ref` del propio dev/CI (default "origin/main")
    // y se interpola en un comando git de solo lectura. El harness es tooling
    // local de confianza, no un endpoint; no hay superficie de inyección remota.
    // nosemgrep: javascript.lang.security.detect-child-process.detect-child-process
    const merged = execSync(`git diff --name-only ${ref}...HEAD`, { cwd: PROJECT_ROOT, encoding: "utf-8", stdio: ["pipe", "pipe", "pipe"] }).trim();
    if (merged) return merged.split("\n").filter(Boolean);
    const staged = execSync("git diff --name-only --cached", { cwd: PROJECT_ROOT, encoding: "utf-8", stdio: ["pipe", "pipe", "pipe"] }).trim();
    const unstaged = execSync("git diff --name-only", { cwd: PROJECT_ROOT, encoding: "utf-8", stdio: ["pipe", "pipe", "pipe"] }).trim();
    return [...new Set([...staged.split("\n"), ...unstaged.split("\n")].filter(Boolean))];
  } catch { return []; }
}
// ── Checks completos (portados del monolito) ─────────────────────────────────

function checkDocs(projectRoot) {
  process.stdout.write("  ── Documentation Check ──\n");
  const docs = ["ARCHITECTURE.md", "AGENTS.md", "FEATURES.md", "QUICKSTART.md"];
  const missing = docs.filter(d => !fs.existsSync(path.join(projectRoot, d)));
  if (missing.length > 0) {
    process.stdout.write(`  ❌ Missing: ${missing.join(", ")}\n`);
    return { passed: false, output: `Missing docs: ${missing.join(", ")}`, errors: missing, warnings: [] };
  }
  process.stdout.write("  ✅ All documentation files present\n");
  return { passed: true, output: "Documentation OK", errors: [], warnings: [] };
}

function checkSecurityHeaders(projectRoot) {
  process.stdout.write("  ── Security Headers Check ──\n");
  let adminCount = 0;

  // Check admin API guards
  const adminDir = path.join(projectRoot, "app/api/admin");
  if (fs.existsSync(adminDir)) {
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) walk(path.join(dir, entry.name));
        else if (entry.name === "route.ts") adminCount++;
      }
    };
    walk(adminDir);
  }
  process.stdout.write(`  ${adminCount > 0 ? "✅" : "⚠️"} ${adminCount} Admin API routes\n`);

  // Check security headers in next.config
  const nextConfig = fs.readFileSync(path.join(projectRoot, "next.config.mjs"), "utf-8");
  const headersOk = nextConfig.includes("Content-Security-Policy") && nextConfig.includes("X-Frame-Options");
  process.stdout.write(`  ${headersOk ? "✅" : "❌"} Security headers configured\n`);

  // Check NEXTAUTH_SECRET fallback
  const authTs = fs.readFileSync(path.join(projectRoot, "auth.ts"), "utf-8");
  const nextauthOk = authTs.includes("NEXTAUTH_SECRET") && (authTs.includes("fallback") || authTs.includes("randomUUID"));
  process.stdout.write(`  ${nextauthOk ? "✅" : "❌"} NEXTAUTH_SECRET fallback\n`);

  const passed = headersOk && nextauthOk;
  return { passed, output: `Admin: ${adminCount}, Headers: ${headersOk}, NextAuth: ${nextauthOk}` };
}

function checkLoopMetrics() {
  const METRICS_FILE = process.env.LOOP_METRICS_FILE || path.join(VALIDATION_DIR, "loop-metrics.json");
  const THRESHOLD = parseFloat(process.env.LOOP_REWORK_THRESHOLD || "1.5");
  process.stdout.write(`  ⏳ Loop metrics (rework/duracion)... `);
  try {
    const data = JSON.parse(fs.readFileSync(METRICS_FILE, "utf-8"));
    const events = Array.isArray(data.events) ? data.events : [];
    if (events.length === 0) { process.stdout.write("ℹ️  (sin eventos)\n"); return { passed: true, output: "No events" }; }
    const total = events.length;
    const totalIter = events.reduce((s, e) => s + (e.iterations || 1), 0);
    const totalGatesFailed = events.reduce((s, e) => s + (e.gatesFailed || 0), 0);
    const escalations = events.filter((e) => e.escalated).length;
    const reworkRate = (totalIter / total).toFixed(2);
    const blocked = totalIter / total > THRESHOLD;
    const line = `(${total} eventos, rework ${reworkRate}/ev, gatesFail ${totalGatesFailed}, escalados ${escalations})`;
    if (blocked) { process.stdout.write(`❌ ${line}\n`); return { passed: false, output: `Rework ${reworkRate} > threshold ${THRESHOLD}` }; }
    process.stdout.write(`✅ ${line}\n`);
    return { passed: true, output: line };
  } catch { process.stdout.write("ℹ️  (no metrics file)\n"); return { passed: true, output: "No metrics file" }; }
}

function checkFileSizes(projectRoot) {
  const MAX_LINES = 500;
  process.stdout.write(`  ⏳ File size check... `);
  const exemptPatterns = [/^lib\/constants\//, /^lib\/db\/schema\.ts$/, /^scripts\//, /^drizzle\//, /^tests\//];
  const bigFiles = [];
  const walk = (dir, rel = "") => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === ".next" || entry.name === "coverage" || entry.name === ".stryker-tmp") continue;
      const fullPath = path.join(dir, entry.name);
      const relPath = path.join(rel, entry.name);
      if (entry.isDirectory()) { walk(fullPath, relPath); continue; }
      if (!/\.(ts|tsx|js|jsx)$/.test(entry.name)) continue;
      if (exemptPatterns.some(p => p.test(relPath))) continue;
      try {
        const lines = fs.readFileSync(fullPath, "utf-8").split("\n").length;
        if (lines > MAX_LINES) bigFiles.push({ file: relPath, lines });
      } catch { /* skip unreadable files */ }
    }
  };
  walk(projectRoot);
  if (bigFiles.length > 0) {
    const msg = bigFiles.map(f => `  ${f.file}: ${f.lines} lines`).join("\n");
    process.stdout.write(`⚠️ ${bigFiles.length} files > ${MAX_LINES} lines\n`);
    return { passed: false, output: `Large files:\n${msg}` };
  }
  process.stdout.write("✅\n");
  return { passed: true, output: "All files within limits" };
}

function checkEvidenceManifest() {
  process.stdout.write(`  ⏳ Evidence manifest (completionClaim)... `);
  const entry = latestEvidenceEntry(ARTIFACTS_DIR);
  if (!entry) { process.stdout.write("❌ (no artifact entries found)\n"); return { passed: false, output: "No artifact entries found." }; }
  const manifest = readEvidenceManifest(ARTIFACTS_DIR, entry);
  if (!manifest) { process.stdout.write(`❌ (missing manifest in ${entry})\n`); return { passed: false, output: `No evidence-manifest.json in ${entry}.` }; }
  const claimable = deriveCompletionClaim(manifest, ARTIFACTS_DIR, entry);
  if (!claimable) { process.stdout.write(`❌ (completionClaim=false in ${entry})\n`); return { passed: false, output: `completionClaim=false in ${entry}.` }; }
  process.stdout.write(`✅ (${entry}: completionClaim=true)\n`);
  return { passed: true, output: `${entry}: valid` };
}

function checkRiskPolicy(baseRef) {
  process.stdout.write(`  ⏳ Risk policy... `);
  const changedFiles = getChangedFiles(baseRef);
  const { risk, most_sensitive_file: sensitive } = riskRules.getMaxRisk(changedFiles);
  const REQUIRED_GATES = ["typecheck", "lint", "unit_tests", "secrets", "sast", "migrations"];
  if (risk === "HIGH") {
    const evidence = readEvidenceManifest(ARTIFACTS_DIR, latestEvidenceEntry(ARTIFACTS_DIR));
    const gatesRun = evidence?.gatesRun || readGlobalEvidence()?.gatesRun || {};
    const skipped = REQUIRED_GATES.filter(g => { const rid = resolveGateId(g); return !gatesRun[rid] || gatesRun[rid].status === "not-run"; });
    const issues = [];
    if (skipped.length > 0) issues.push(`HIGH risk (${sensitive}): skipped gates: ${skipped.join(", ")}`);
    const entry = latestEvidenceEntry(ARTIFACTS_DIR);
    if (!entry || !readEvidenceManifest(ARTIFACTS_DIR, entry)) issues.push(`HIGH risk: evidence-manifest.json required`);
    if (issues.length > 0) { process.stdout.write(`❌ (HIGH risk: ${sensitive})\n`); return { passed: false, output: issues.join("\n") }; }
    process.stdout.write(`✅ (HIGH risk: ${sensitive})\n`);
    return { passed: true, output: `Risk: HIGH (${sensitive})` };
  }
  if (risk === "MEDIUM") {
    const evidence = readEvidenceManifest(ARTIFACTS_DIR, latestEvidenceEntry(ARTIFACTS_DIR));
    const gatesRun = evidence?.gatesRun || readGlobalEvidence()?.gatesRun || {};
    const skipped = REQUIRED_GATES.filter(g => !gatesRun[g] || gatesRun[g].status === "not-run");
    if (skipped.length > 0) { process.stdout.write(`❌ (MEDIUM risk: ${sensitive})\n`); return { passed: false, output: `MEDIUM risk: skipped gates: ${skipped.join(", ")}` }; }
    process.stdout.write(`✅ (MEDIUM risk: ${sensitive})\n`);
    return { passed: true, output: `Risk: MEDIUM (${sensitive})` };
  }
  process.stdout.write(`✅ (LOW risk)\n`);
  return { passed: true, output: `Risk: LOW` };
}

function readGlobalEvidence() {
  try { return JSON.parse(fs.readFileSync(EVIDENCE_FILE, "utf-8")); } catch { return null; }
}

module.exports = {
  PROJECT_ROOT,
  VALIDATION_DIR,
  EVIDENCE_FILE,
  ARTIFACTS_DIR,
  getChangedFiles,
  checkDocs,
  checkSecurityHeaders,
  checkLoopMetrics,
  checkFileSizes,
  checkEvidenceManifest,
  checkRiskPolicy,
  readGlobalEvidence,
};
