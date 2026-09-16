#!/usr/bin/env node

/**
 * validate-harness.js — Validation gate harness
 *
 * Usage:
 *   node scripts/validate-harness.js --all          Run all gates
 *   node scripts/validate-harness.js --typecheck     Only typecheck
 *   node scripts/validate-harness.js --lint          Only lint
 *   node scripts/validate-harness.js --tests         Only unit tests
 *   node scripts/validate-harness.js --api           Only API tests (requires Playwright)
 *   node scripts/validate-harness.js --e2e           Only E2E tests (requires Playwright)
 *   node scripts/validate-harness.js --build         Only build
 *   node scripts/validate-harness.js --secrets       Only gitleaks secrets scan
 *   node scripts/validate-harness.js --sast          Only Semgrep SAST scan
 *   node scripts/validate-harness.js --code-review   Only OCR code review
 *   node scripts/validate-harness.js --audit-deps    Only dependencies audit
 *   node scripts/validate-harness.js --env-vars      Only env vars check
 *   node scripts/validate-harness.js --migrations    Only migration journal check
 *   node scripts/validate-harness.js --snapshot      Only snapshot consistency check
 *   node scripts/validate-harness.js --security      Only security headers check
 *   node scripts/validate-harness.js --file-size     Only file size check
 *   node scripts/validate-harness.js --coverage      Only coverage regression check (baseline per module)
 *   node scripts/validate-harness.js --evidence       Only evidence manifest check (completionClaim)
 *   node scripts/validate-harness.js --loop-metrics   Only loop engineering metrics check
 *   node scripts/validate-harness.js --status        Only read current status
 *   node scripts/validate-harness.js --fix           Run eslint --fix before gates
 *
 * Returns exit code 0 if all gates pass, 1 if any fail.
 */

import { execSync, spawn } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, "..");
const VALIDATION_FILE = path.join(PROJECT_ROOT, ".validation", "status.json");
const VALIDATION_DIR = path.join(PROJECT_ROOT, ".validation");
const BASELINE_FILE = path.join(VALIDATION_DIR, "baseline.json");
const COVERAGE_BASELINE_FILE = path.join(VALIDATION_DIR, "coverage-baseline.json");
const EVIDENCE_FILE = path.join(VALIDATION_DIR, "evidence.json");
const ARTIFACTS_DIR = path.join(PROJECT_ROOT, "production_artifacts");

// ── Config ──────────────────────────────────────────────────────────────────
const GATES = [
  { id: "typecheck", label: "TypeScript", cmd: "npx tsc --noEmit", severity: "error" },
  { id: "lint", label: "Lint", cmd: "pnpm run lint", severity: "warning" },
  { id: "unit_tests", label: "Unit Tests", cmd: 'bash -c \'set -o pipefail; pnpm run test:unit 2>&1 | tail -40\'', severity: "error", timeout: 600_000 },
  { id: "api_tests", label: "API Tests", cmd: "npx playwright test tests/api/ --reporter=list 2>&1 | tail -30", severity: "warning", optional: true },
  { id: "e2e_tests", label: "E2E Tests", cmd: "npx playwright test tests/e2e/ --reporter=list 2>&1 | tail -30", severity: "warning" },
  { id: "build", label: "Build", cmd: "npx next build", severity: "error", timeout: 1_200_000 },
  { id: "secrets", label: "Secrets (gitleaks)", cmd: "pnpm run security:secrets 2>&1 | tail -20", severity: "error" },
  { id: "sast", label: "SAST (semgrep)", cmd: "pnpm run security:sast 2>&1 && echo '---JSON-REPORT---' && cat .validation/semgrep-report.json", severity: "warning" },
  { id: "api_integration", label: "API Integration Tests", cmd: "node scripts/check-api-integration.js", severity: "warning" },
  { id: "code_review", label: "Code Review (OCR)", cmd: "node scripts/ocr-review.js 2>&1", severity: "warning" },
  { id: "audit_deps", label: "Dependencies Audit", cmd: "pnpm run security:deps 2>&1 | tail -30", severity: "error" },
  { id: "env_vars", label: "Env Vars", cmd: "node scripts/check-env-vars.js 2>&1", severity: "warning" },
];

// ── Helpers ─────────────────────────────────────────────────────────────────

function readStatus() {
  try {
    return JSON.parse(fs.readFileSync(VALIDATION_FILE, "utf-8"));
  } catch {
    return { status: "none", last_validated: null, gates_passed: 0, gates_failed: 0, failed_gates: [], message: "Status file not found" };
  }
}

function writeStatus(status) {
  fs.mkdirSync(VALIDATION_DIR, { recursive: true });
  fs.writeFileSync(VALIDATION_FILE, JSON.stringify(status, null, 2) + "\n");
}

// ── Test regression baseline ─────────────────────────────────────────────────
// Detecta regresiones de cantidad de tests comparando contra el último conteo
// registrado (`.validation/baseline.json`). El delta se calcula tras el gate
// unit_tests; si baja y el gate es error → el harness reporta regresión.

function readBaseline() {
  try {
    return JSON.parse(fs.readFileSync(BASELINE_FILE, "utf-8"));
  } catch {
    return {};
  }
}

function writeBaseline(baseline) {
  fs.mkdirSync(VALIDATION_DIR, { recursive: true });
  fs.writeFileSync(BASELINE_FILE, JSON.stringify(baseline, null, 2) + "\n");
}

function extractTestCount(output) {
  // Jest/Playwright summary: "Tests: 1635 passed, 1635 total" o "1635 passed"
  const match = output.match(/Tests:\s+(\d+)\s+passed/);
  return match ? parseInt(match[1], 10) : null;
}

// ── Process-tree-safe command runner ─────────────────────────────────────────
// Fix: `spawn` con `detached: true` crea un process group nuevo; el timeout y
// las señales matan TODO el árbol con `process.kill(-pid, ...)`.

let currentGateChild = null;

function killProcessTree(child) {
  if (!child || child.killed) return;
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    try { child.kill("SIGTERM"); } catch { /* process already dead */ }
  }
}

["SIGINT", "SIGTERM"].forEach((sig) => {
  process.on(sig, () => {
    killProcessTree(currentGateChild);
    process.exit(130);
  });
});

function runGateCommand(cmd, timeoutMs, cwd = PROJECT_ROOT) {
  return new Promise((resolve) => {
    const child = spawn(cmd, {
      cwd,
      shell: true,
      detached: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    currentGateChild = child;
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      child.stdout?.destroy();
      child.stderr?.destroy();
      killProcessTree(child);
      if (!settled) {
        settled = true;
        resolve({ stdout, stderr, exitCode: null, killed: true });
      }
    }, timeoutMs);
    timer.unref();
    child.stdout.on("data", (d) => { stdout += d.toString(); });
    child.stderr.on("data", (d) => { stderr += d.toString(); });
    child.on("error", () => {
      clearTimeout(timer);
      child.stdout?.destroy();
      child.stderr?.destroy();
      if (!settled) {
        settled = true;
        resolve({ stdout, stderr, exitCode: 1, killed: false });
      }
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      child.stdout?.destroy();
      child.stderr?.destroy();
      if (currentGateChild === child) currentGateChild = null;
      if (!settled) {
        settled = true;
        resolve({ stdout, stderr, exitCode: code, killed: signal !== null });
      }
    });
  });
}

async function runGate(gate) {
  const label = gate.label;
  process.stdout.write(`  ⏳ ${label}... `);
  const start = Date.now();
  const { stdout, stderr, exitCode, killed } = await runGateCommand(gate.cmd, gate.timeout || 120_000);
  const output = stdout + stderr;
  const ok = !killed && exitCode === 0;
  if (!ok) {
    const msg = output.trim().split("\n").slice(-10).join("\n");
    process.stdout.write(killed ? `❌ (timeout, tree killed)\n` : `❌\n`);
    return { passed: false, output: msg, command: gate.cmd, exitCode: exitCode ?? 1, durationMs: Date.now() - start, testCount: null, testDelta: null };
  }
  // Extract test results summary if it's a test gate
  let testCount = null;
  let testDelta = null;
  if (gate.id === "unit_tests" || gate.id === "api_tests" || gate.id === "e2e_tests") {
    const lines = output.trim().split("\n").filter(l => l.includes("Tests:") || l.includes("Suites:"));
    const summary = lines.length > 0 ? lines[lines.length - 1].trim() : "ok";
    testCount = extractTestCount(output);
    if (testCount !== null && gate.id === "unit_tests") {
      const baseline = readBaseline();
      const prev = baseline[gate.id] ?? null;
      testDelta = prev === null ? null : testCount - prev;
      baseline[gate.id] = testCount;
      writeBaseline(baseline);
    }
    process.stdout.write(`✅ ${summary}`);
    if (testDelta !== null) {
      process.stdout.write(` ${testDelta >= 0 ? "+" : ""}${testDelta}`);
    }
    process.stdout.write("\n");
  } else if (gate.id === "sast") {
    const jsonPart = output.split("---JSON-REPORT---\n")[1];
    if (jsonPart) {
      try {
        const report = JSON.parse(jsonPart);
        const total = report.results?.length || 0;
        const errors = report.results?.filter(r => r.extra?.severity === "ERROR" || r?.extra?.severity === "error").length || 0;
        const warnings = report.results?.filter(r => r.extra?.severity === "WARNING" || r?.extra?.severity === "warning").length || 0;
        const info = report.results?.filter(r => r.extra?.severity === "INFO" || r?.extra?.severity === "info").length || 0;
        process.stdout.write(`✅ ${total} findings (${errors} errors, ${warnings} warnings, ${info} info)\n`);
      } catch {
        process.stdout.write("✅ (report saved to .validation/semgrep-report.json)\n");
      }
    } else {
      process.stdout.write("✅\n");
    }
  } else {
    process.stdout.write("✅\n");
  }
  return { passed: true, output: output.trim(), command: gate.cmd, exitCode: 0, durationMs: Date.now() - start, testCount, testDelta };
}

// ── Migration Journal Check ──────────────────────────────────────────────────

function checkMigrations() {
  process.stdout.write(`  ⏳ Migration journal consistency... `);
  const drizzlePath = path.join(PROJECT_ROOT, "drizzle");
  const journalPath = path.join(drizzlePath, "meta", "_journal.json");

  if (!fs.existsSync(journalPath)) {
    process.stdout.write("✅ (no migrations yet)\n");
    return { passed: true, output: "_journal.json not found — no migrations" };
  }

  const sqlFiles = fs.readdirSync(drizzlePath)
    .filter(f => f.endsWith('.sql'))
    .map(f => f.replace(/\.sql$/, ''));

  let journal;
  try {
    journal = JSON.parse(fs.readFileSync(journalPath, "utf-8"));
  } catch (e) {
    process.stdout.write("❌ (invalid _journal.json)\n");
    return { passed: false, output: `Invalid _journal.json: ${e.message}` };
  }

  const journalTags = (journal.entries || []).map(e => e.tag);
  const orphans = sqlFiles.filter(tag => !journalTags.includes(tag));

  if (orphans.length > 0) {
    process.stdout.write(`❌ (${orphans.length} orphan migrations)\n`);
    return {
      passed: false,
      output: `Archivos SQL sin entry en _journal.json:\n${orphans.map(f => `  - ${f}.sql`).join("\n")}\n\nUsa pnpm run db:generate para crear migraciones con journal automático.`,
    };
  }

  process.stdout.write(`✅ (${sqlFiles.length} migrations registered)\n`);
  return { passed: true, output: `${sqlFiles.length} migration files, all registered in journal` };
}

// ── Snapshot Consistency Check (--snapshot) ──────────────────────────────────

function checkSnapshots() {
  const issues = [];
  const warnings = [];
  const drizzlePath = path.join(PROJECT_ROOT, "drizzle");
  const metaPath = path.join(drizzlePath, "meta");
  const journalPath = path.join(metaPath, "_journal.json");
  const schemaPath = path.join(PROJECT_ROOT, "lib", "db", "schema.ts");

  if (!fs.existsSync(journalPath)) {
    process.stdout.write(`  ⏳ Snapshot consistency... ✅ (no migrations yet)\n`);
    return { passed: true, output: "No migrations yet" };
  }

  let journal;
  try {
    journal = JSON.parse(fs.readFileSync(journalPath, "utf-8"));
  } catch (e) {
    return { passed: false, output: `Invalid _journal.json: ${e.message}` };
  }

  const entries = journal.entries || [];
  if (entries.length === 0) {
    return { passed: true, output: "No journal entries" };
  }

  // 1. Check the latest entry has a snapshot
  const last = entries[entries.length - 1];
  const snapshotFile = path.join(metaPath, `${String(last.idx).padStart(4, '0')}_snapshot.json`);

  if (!fs.existsSync(snapshotFile)) {
    issues.push(`Missing snapshot for latest journal entry ${last.idx} (${last.tag})`);
  } else if (fs.existsSync(schemaPath)) {
    // 2. Check mtime vs schema.ts
    const snapMtime = fs.statSync(snapshotFile).mtimeMs;
    const schemaMtime = fs.statSync(schemaPath).mtimeMs;
    if (schemaMtime > snapMtime + 5000) {
      warnings.push(`schema.ts is newer than latest snapshot — run 'pnpm run db:generate' to sync`);
    }
  }

  const passed = issues.length === 0;
  const output = [];
  if (issues.length > 0) output.push(`Issues:\n${issues.map(i => `  ❌ ${i}`).join("\n")}`);
  if (warnings.length > 0) output.push(`Warnings:\n${warnings.map(w => `  ⚠️  ${w}`).join("\n")}`);
  if (output.length === 0) output.push("All snapshot checks passed.");

  return { passed, output: output.join("\n"), warnings };
}

// ── Security Headers Check (--security) ───────────────────────────────────────

function checkSecurity() {
  process.stdout.write("\n");
  process.stdout.write("  ── Security Headers Check ──\n");

  const issues = [];

  // ── 1. Admin API endpoints (guard check) ─────────────────────────────
  process.stdout.write("  1/3 Admin API guards... ");
  const adminRoutes = [];
  const adminApiDir = path.join(PROJECT_ROOT, "app", "api", "admin");
  const findRouteFiles = (dir) => {
    if (!fs.existsSync(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) findRouteFiles(fullPath);
      else if (entry.name === "route.ts") adminRoutes.push(fullPath);
    }
  };
  findRouteFiles(adminApiDir);

  const adminIssues = [];
  for (const routeFile of adminRoutes) {
    const content = fs.readFileSync(routeFile, "utf-8");
    const relPath = path.relative(PROJECT_ROOT, routeFile);

    const hasGuard = content.includes("guardAdmin");
    const hasAudit = content.includes("auditCreate") || content.includes("auditUpdate") || content.includes("auditDelete") || content.includes("audit");

    if (!hasGuard) adminIssues.push(`    ${relPath}: missing guardAdmin`);
    if ((content.includes("POST") || content.includes("PUT") || content.includes("DELETE"))) {
      if (!hasAudit) adminIssues.push(`    ${relPath}: mutating endpoint without audit logging`);
    }
  }

  if (adminIssues.length > 0) {
    process.stdout.write(`⚠️  (${adminIssues.length} issues)\n`);
    issues.push(...adminIssues);
  } else {
    process.stdout.write(`✅ (${adminRoutes.length} endpoints)\n`);
  }

  // ── 2. Security headers in next.config.mjs ─────────────────────────────────
  process.stdout.write("  2/3 Security headers... ");
  const nextConfigPath = path.join(PROJECT_ROOT, "next.config.mjs");
  let configContent = "";
  if (fs.existsSync(nextConfigPath)) {
    configContent = fs.readFileSync(nextConfigPath, "utf-8");
  }

  const headerChecks = [
    { name: "X-Content-Type-Options", pattern: "X-Content-Type-Options" },
    { name: "X-Frame-Options", pattern: "X-Frame-Options" },
    { name: "Referrer-Policy", pattern: "Referrer-Policy" },
  ];

  const layoutHeaders = [];
  for (const check of headerChecks) {
    if (!configContent.includes(check.pattern)) {
      layoutHeaders.push(`    Missing header: ${check.name}`);
    }
  }

  if (layoutHeaders.length > 0) {
    process.stdout.write(`⚠️  (${layoutHeaders.length} missing)\n`);
    issues.push(...layoutHeaders);
  } else {
    process.stdout.write("✅\n");
  }

  // ── 3. NEXTAUTH_SECRET fallback check ─────────────────────────────────
  process.stdout.write("  3/3 NEXTAUTH_SECRET fallback... ");
  const authPath = path.join(PROJECT_ROOT, "auth.ts");
  if (fs.existsSync(authPath)) {
    const authContent = fs.readFileSync(authPath, "utf-8");
    if (authContent.includes("fallback-secret-only-for-dev")) {
      process.stdout.write("⚠️  (fallback hardcoded)\n");
      issues.push("    auth.ts: NEXTAUTH_SECRET has hardcoded fallback 'fallback-secret-only-for-dev'");
    } else {
      process.stdout.write("✅\n");
    }
  } else {
    process.stdout.write("⚠️  (auth.ts not found)\n");
  }

  const passed = issues.length === 0;
  const output = issues.length > 0
    ? `Security issues found (${issues.length}):\n${issues.join("\n")}`
    : "All security checks passed.";

  return { passed, output, issues };
}

// ── File Size Check ─────────────────────────────────────────────────────────

function checkFileSizes() {
  const issues = [];
  const MAX_LINES = 500;
  const EXEMPT_DIRS = ["node_modules", ".next", "coverage", "production_artifacts", "drizzle", ".engram", ".unlighthouse"];
  const EXEMPT_PATTERNS = [/^lib\/constants\//, /^lib\/db\/schema\.ts$/, /^scripts\//, /^lib\/api-docs\/spec\.ts$/];

  const srcDirs = ["app", "components", "lib", "hooks"];
  for (const dir of srcDirs) {
    const fullPath = path.join(PROJECT_ROOT, dir);
    if (!fs.existsSync(fullPath)) continue;
    const walkDir = (currentDir) => {
      const entries = fs.readdirSync(currentDir, { withFileTypes: true });
      for (const entry of entries) {
        const fullEntry = path.join(currentDir, entry.name);
        if (entry.isDirectory()) {
          if (!EXEMPT_DIRS.includes(entry.name)) walkDir(fullEntry);
        } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
          const relPath = path.relative(PROJECT_ROOT, fullEntry);
          const isExempt = EXEMPT_PATTERNS.some(p => p.test(relPath));
          if (isExempt) continue;

          const content = fs.readFileSync(fullEntry, "utf-8");
          const lines = content.split("\n");
          let codeLines = 0;
          for (const line of lines) {
            const trimmed = line.trim();
            if (trimmed === "" || trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*") || trimmed.startsWith("*/")) continue;
            codeLines++;
          }
          if (codeLines > MAX_LINES) {
            issues.push(`    ${relPath}: ${codeLines} lines (max ${MAX_LINES})`);
          }
        }
      }
    };
    walkDir(fullPath);
  }

  const passed = issues.length === 0;
  const output = passed
    ? `All source files under ${MAX_LINES} lines.`
    : `Files exceeding ${MAX_LINES} lines (${issues.length}):\n${issues.join("\n")}`;

  return { passed, output, issues };
}

// ── Coverage Check (--coverage) ───────────────────────────────────────────────
// Amplía el radar de cobertura a app/api/, components/ y hooks/ (que antes
// quedaban fuera del collectCoverageFrom). No usa thresholds duros (lib/ los
// tiene en jest.config.js) sino un baseline por módulo que detecta regresiones
// >3% — "los flujos no vuelven a pasar sin cobertura correcta".

const COVERAGE_TOLERANCE = 3; // % de caída permitida por módulo vs baseline
const COVERAGE_MODULES = [
  { id: "lib", pattern: "/lib/" },
  { id: "app_api", pattern: "/app/api/" },
  { id: "components", pattern: "/components/" },
  { id: "hooks", pattern: "/hooks/" },
];

function readCoverageBaseline() {
  try {
    return JSON.parse(fs.readFileSync(COVERAGE_BASELINE_FILE, "utf-8"));
  } catch {
    return null;
  }
}

function writeCoverageBaseline(baseline) {
  fs.mkdirSync(VALIDATION_DIR, { recursive: true });
  fs.writeFileSync(COVERAGE_BASELINE_FILE, JSON.stringify(baseline, null, 2) + "\n");
}

// Ejecuta jest con la config ampliada y agrupa el coverage-summary por módulo.
function runCoverage() {
  try {
    execSync("npx jest --config jest.coverage.config.js --coverage --silent --no-cache", {
      cwd: PROJECT_ROOT,
      encoding: "utf-8",
      stdio: ["pipe", "pipe", "pipe"],
      timeout: 600_000,
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch {
    // jest exit code != 0 con coverage: la config ampliada no tiene thresholds,
    // pero si hay tests fallidos el run falla. El summary igual se escribe.
  }
  const summaryPath = path.join(PROJECT_ROOT, "coverage", "coverage-summary.json");
  if (!fs.existsSync(summaryPath)) return null;
  try {
    const summary = JSON.parse(fs.readFileSync(summaryPath, "utf-8"));
    const modules = {};
    for (const mod of COVERAGE_MODULES) {
      let lines = 0, branches = 0, functions = 0, statements = 0, count = 0;
      for (const [file, stats] of Object.entries(summary)) {
        if (file === "total") continue;
        if (file.includes(mod.pattern)) {
          lines += stats.lines?.pct ?? 0;
          branches += stats.branches?.pct ?? 0;
          functions += stats.functions?.pct ?? 0;
          statements += stats.statements?.pct ?? 0;
          count++;
        }
      }
      if (count > 0) {
        modules[mod.id] = {
          lines: round1(lines / count),
          branches: round1(branches / count),
          functions: round1(functions / count),
          statements: round1(statements / count),
          files: count,
        };
      }
    }
    return { modules, total: summary.total };
  } catch {
    return null;
  }
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

function checkCoverage() {
  process.stdout.write(`  ⏳ Coverage regression (baseline)... `);
  const result = runCoverage();
  if (!result) {
    process.stdout.write("❌ (no coverage-summary.json generated)\n");
    return { passed: false, output: "Coverage run failed: coverage/coverage-summary.json not generated." };
  }

  const baseline = readCoverageBaseline();
  if (!baseline) {
    writeCoverageBaseline(result.modules);
    process.stdout.write(`✅ (baseline initialized: ${Object.keys(result.modules).join(", ")})\n`);
    return { passed: true, output: `Coverage baseline created: ${JSON.stringify(result.modules)}` };
  }

  const drops = [];
  for (const [mod, stats] of Object.entries(result.modules)) {
    const prev = baseline[mod];
    if (!prev) continue;
    for (const metric of ["lines", "branches", "functions", "statements"]) {
      const delta = round1((stats[metric] ?? 0) - (prev[metric] ?? 0));
      if (delta < -COVERAGE_TOLERANCE) {
        drops.push(`${mod}.${metric}: ${prev[metric]}% → ${stats[metric]}% (${delta}%)`);
      }
    }
  }

  if (drops.length > 0) {
    process.stdout.write(`❌ (${drops.length} regressions)\n`);
    return { passed: false, output: `Coverage regressions >${COVERAGE_TOLERANCE}%:\n  ${drops.join("\n  ")}` };
  }

  // Sin regresiones → actualizar baseline (forward-looking, siempre al alza)
  writeCoverageBaseline(result.modules);
  process.stdout.write(`✅ (lib ${result.modules.lib?.lines ?? "-"}% | app_api ${result.modules.app_api?.lines ?? "-"}% | components ${result.modules.components?.lines ?? "-"}% | hooks ${result.modules.hooks?.lines ?? "-"}%)\n`);
  return { passed: true, output: `Coverage OK: ${JSON.stringify(result.modules)}` };
}

// ── Evidence Manifest Check (--evidence) ──────────────────────────────────────
// "terminar exige evidencia". El workflow no puede declarar terminado
// sin un manifest machine-readable con completionClaim=true respaldado por gates.

const REQUIRED_ERROR_GATES = ["typecheck", "unit_tests", "build", "secrets", "migrations_check"];

function latestArtifactEntry() {
  if (!fs.existsSync(ARTIFACTS_DIR)) return null;
  const entries = fs.readdirSync(ARTIFACTS_DIR)
    .filter(f => f !== "previous")
    .filter(f => fs.statSync(path.join(ARTIFACTS_DIR, f)).isDirectory())
    .sort()
    .reverse();
  return entries.length > 0 ? entries[0] : null;
}

// Selección del entry cuya evidencia validar. Ordena por mtime desc y prioriza
// los entries con evidence-manifest.json para que un backfill a un entry viejo
// no haga "ganar" a ese entry sobre uno más reciente.
function latestEvidenceEntry() {
  if (!fs.existsSync(ARTIFACTS_DIR)) return null;
  const entries = fs.readdirSync(ARTIFACTS_DIR)
    .filter(f => f !== "previous")
    .filter(f => fs.statSync(path.join(ARTIFACTS_DIR, f)).isDirectory());
  if (entries.length === 0) return null;
  const byMtimeDesc = (a, b) => fs.statSync(path.join(ARTIFACTS_DIR, b)).mtimeMs - fs.statSync(path.join(ARTIFACTS_DIR, a)).mtimeMs;
  const withManifest = entries.filter(e => fs.existsSync(path.join(ARTIFACTS_DIR, e, "evidence-manifest.json"))).sort(byMtimeDesc);
  const withoutManifest = entries.filter(e => !fs.existsSync(path.join(ARTIFACTS_DIR, e, "evidence-manifest.json"))).sort(byMtimeDesc);
  return (withManifest.length > 0 ? withManifest[0] : withoutManifest[0]);
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- utility for evidence manifest gate ID resolution
function resolveGateId(id) {
  return id === "migrations" ? "migrations_check" : id;
}

function readEvidenceManifest(entry) {
  const manifestPath = path.join(ARTIFACTS_DIR, entry, "evidence-manifest.json");
  if (!fs.existsSync(manifestPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(manifestPath, "utf-8"));
  } catch {
    return null;
  }
}

function deriveCompletionClaim(manifest) {
  if (!manifest || !manifest.gatesRun) return false;
  const gates = manifest.gatesRun;
  const allRequiredPass = REQUIRED_ERROR_GATES.every(g => {
    const gate = gates[g];
    return gate && gate.status === "pass";
  });
  if (!allRequiredPass) return false;
  if (manifest.riskLevel === "HIGH") {
    const hasEscalation = fs.existsSync(path.join(ARTIFACTS_DIR, manifest.change_id || "", "escalation-report.md"))
      || fs.existsSync(path.join(ARTIFACTS_DIR, latestEvidenceEntry(), "escalation-report.md"));
    if (!hasEscalation) return false;
  }
  return true;
}

function deriveCompletionClaimFromRun(gatesRun, riskLevel, artifactEntry) {
  const allRequiredPass = REQUIRED_ERROR_GATES.every(g => {
    const gate = gatesRun[g];
    return gate && gate.status === "pass";
  });
  if (!allRequiredPass) return false;
  if (riskLevel === "HIGH") {
    const manifest = artifactEntry ? readEvidenceManifest(artifactEntry) : null;
    return Boolean(manifest && deriveCompletionClaim(manifest));
  }
  return true;
}

function checkEvidence() {
  process.stdout.write(`  ⏳ Evidence manifest (completionClaim)... `);
  const entry = latestEvidenceEntry();
  if (!entry) {
    process.stdout.write("❌ (no artifact entries found)\n");
    return { passed: false, output: "No artifact entries found in production_artifacts/ — evidence manifest required." };
  }
  const manifest = readEvidenceManifest(entry);
  if (!manifest) {
    process.stdout.write(`❌ (missing evidence-manifest.json in ${entry})\n`);
    return { passed: false, output: `Latest artifact entry "${entry}" has no evidence-manifest.json. "Sin evidencia, no hay terminación."` };
  }
  const claimable = deriveCompletionClaim(manifest);
  if (!claimable) {
    process.stdout.write(`❌ (completionClaim=false in ${entry})\n`);
    return { passed: false, output: `evidence-manifest.json in "${entry}" has completionClaim=false. Required error gates must pass: ${REQUIRED_ERROR_GATES.join(", ")}.` };
  }
  process.stdout.write(`✅ (${entry}: completionClaim=true)\n`);
  return { passed: true, output: `${entry}: evidence manifest válido, completionClaim=true` };
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- utility for reading global evidence file
function readGlobalEvidence() {
  try {
    return JSON.parse(fs.readFileSync(EVIDENCE_FILE, "utf-8"));
  } catch {
    return null;
  }
}

// ── Loop Engineering Metrics Check (--loop-metrics) ───────────────────────────
// G1 (Loop Engineering): reporta la tendencia del loop de desarrollo acumulada
// en `.validation/loop-metrics.json` (rework rate, gates fallados, escalamientos).

const LOOP_METRICS_FILE = process.env.LOOP_METRICS_FILE || path.join(VALIDATION_DIR, "loop-metrics.json");
const LOOP_REWORK_THRESHOLD = parseFloat(process.env.LOOP_REWORK_THRESHOLD || "1.5");

function checkLoopMetrics() {
  process.stdout.write(`  ⏳ Loop metrics (rework/duracion)... `);
  try {
    const raw = fs.readFileSync(LOOP_METRICS_FILE, "utf-8");
    const data = JSON.parse(raw);
    const events = Array.isArray(data.events) ? data.events : [];
    if (events.length === 0) {
      process.stdout.write("ℹ️  (sin eventos — usa scripts/loop-metrics.js --record al cerrar workflows)\n");
      return { passed: true, output: "Loop metrics: sin eventos registrados aún." };
    }
    const total = events.length;
    const totalIterations = events.reduce((s, e) => s + (e.iterations || 1), 0);
    const totalGatesFailed = events.reduce((s, e) => s + (e.gatesFailed || 0), 0);
    const escalations = events.filter((e) => e.escalated).length;
    const reworkRate = (totalIterations / total).toFixed(2);
    const blocked = totalIterations / total > LOOP_REWORK_THRESHOLD;
    const line = `(${total} eventos, rework ${reworkRate}/ev, gatesFail ${totalGatesFailed}, escalados ${escalations})`;
    if (blocked) {
      process.stdout.write(`❌ ${line} — rework ${reworkRate} supera el umbral ${LOOP_REWORK_THRESHOLD}\n`);
      return {
        passed: false,
        output: `Loop metrics: rework rate ${reworkRate} supera el umbral ${LOOP_REWORK_THRESHOLD} (${total} eventos, gatesFail ${totalGatesFailed}, escalados ${escalations}). Reporte completo: node scripts/loop-metrics.js --report`,
      };
    }
    process.stdout.write(`✅ ${line}\n`);
    return {
      passed: true,
      output: `Loop metrics: ${total} eventos, rework ${reworkRate}/ev, gatesFail ${totalGatesFailed}, escalados ${escalations}. Reporte completo: node scripts/loop-metrics.js --report`,
    };
  } catch {
    process.stdout.write("ℹ️  (sin acumulador todavía)\n");
    return { passed: true, output: "Loop metrics: no loop-metrics.json (se creará con --record)." };
  }
}

// ── Main ────────────────────────────────────────────────────────────────────

async function main() {
  const args = process.argv.slice(2);

  // ── Just show status ────────────────────────────────────────────────────
  if (args.includes("--status")) {
    const status = readStatus();
    console.log(JSON.stringify(status, null, 2));
    process.exit(status.status === "fail" ? 1 : 0);
  }

  // ── Determine which gates to run ────────────────────────────────────────
  const runAll = args.includes("--all") || args.length === 0;
  const runTypecheck = runAll || args.includes("--typecheck");
  const runLint = runAll || args.includes("--lint");
  const runTests = runAll || args.includes("--tests");
  const runApi = runAll || args.includes("--api");
  const runE2e = runAll || args.includes("--e2e");
  const runBuild = runAll || args.includes("--build");
  const runSecrets = runAll || args.includes("--secrets");
  const runSast = runAll || args.includes("--sast");
  const runCodeReview = runAll || args.includes("--code-review");
  const runAuditDeps = runAll || args.includes("--audit-deps");
  const runApiIntegration = runAll || args.includes("--api-integration");
  const runEnvVars = runAll || args.includes("--env-vars");
  const runMigrations = runAll || args.includes("--migrations");
  const runSnapshot = runAll || args.includes("--snapshot");
  const runSecurity = runAll || args.includes("--security");
  const runFileSize = runAll || args.includes("--file-size");
  const runCoverageCheck = runAll || args.includes("--coverage");
  const runEvidence = runAll || args.includes("--evidence");
  const runLoopMetrics = runAll || args.includes("--loop-metrics");

  // ── Auto-fix step ────────────────────────────────────────────────────────
  const runFix = args.includes("--fix");
  if (runFix) {
    console.log("  🛠️  Running eslint --fix...");
    const fixRes = await runGateCommand("pnpm run lint --fix", 60_000);
    if (fixRes.exitCode === 0 && !fixRes.killed) {
      console.log("  ✅ eslint --fix completed");
    } else {
      const msg = (fixRes.stdout + fixRes.stderr).trim().split("\n").slice(-5).join("\n");
      console.log(`  ⚠️  eslint --fix had issues (non-blocking):\n      ${msg}`);
    }
  }

  const gatesToRun = [];
  if (runTypecheck) gatesToRun.push(GATES[0]);
  if (runLint) gatesToRun.push(GATES[1]);
  if (runTests) gatesToRun.push(GATES[2]);
  if (runApi) gatesToRun.push(GATES[3]);
  if (runE2e) gatesToRun.push(GATES[4]);
  if (runBuild) gatesToRun.push(GATES[5]);
  if (runSecrets) gatesToRun.push(GATES[6]);
  if (runSast) gatesToRun.push(GATES[7]);
  if (runApiIntegration) gatesToRun.push(GATES[8]);
  if (runCodeReview) gatesToRun.push(GATES[9]);
  if (runAuditDeps) gatesToRun.push(GATES[10]);
  if (runEnvVars) gatesToRun.push(GATES[11]);

  const extraChecks = [];
  if (runSecurity) extraChecks.push("Security headers");
  if (runEvidence) extraChecks.push("Evidence manifest");
  if (runCoverageCheck) extraChecks.push("Coverage regression");
  if (runLoopMetrics) extraChecks.push("Loop metrics");

  console.log("\n🔍 Validation Harness");
  console.log("  Gates to run:", gatesToRun.length + extraChecks.length);
  console.log("");

  // ── Run each gate ──────────────────────────────────────────────────────
  const results = {};
  const gateResultsMeta = {};
  let passed = 0;
  let failed = 0;
  let warnings = 0;
  const failedGates = [];
  const warningGates = [];

  for (const gate of gatesToRun) {
    const result = await runGate(gate);
    results[gate.id] = result.passed ? "pass" : "fail";
    gateResultsMeta[gate.id] = { exitCode: result.exitCode ?? null, durationMs: result.durationMs ?? null, testCount: result.testCount ?? null, testDelta: result.testDelta ?? null };
    if (result.passed) {
      passed++;
    } else if (gate.severity === "warning" || gate.optional) {
      warnings++;
      warningGates.push({ id: gate.id, label: gate.label, output: result.output });
    } else {
      failed++;
      failedGates.push({ id: gate.id, label: gate.label, output: result.output });
    }
  }

  // Run Migration journal check (error severity - blocks PRs with orphan migrations)
  if (runMigrations) {
    const migResult = checkMigrations();
    results["migrations_check"] = migResult.passed ? "pass" : "fail";
    if (migResult.passed) {
      passed++;
    } else {
      failed++;
      failedGates.push({ id: "migrations_check", label: "Migration journal", output: migResult.output });
    }
  }

  // Run Snapshot consistency check
  if (runSnapshot) {
    const snapResult = checkSnapshots();
    results["snapshot_check"] = snapResult.passed ? "pass" : "warning";
    if (snapResult.passed) {
      passed++;
    } else {
      warnings++;
      warningGates.push({ id: "snapshot_check", label: "Snapshot consistency", output: snapResult.output });
    }
  }

  // Run Security headers check
  if (runSecurity) {
    const secResult = checkSecurity();
    results["security_check"] = secResult.passed ? "pass" : "fail";
    if (secResult.passed) {
      passed++;
    } else {
      warnings++;
      warningGates.push({ id: "security_check", label: "Security headers", output: secResult.output });
    }
  }

  // Run File size check
  if (runFileSize) {
    const fsResult = checkFileSizes();
    results["file_size"] = fsResult.passed ? "pass" : "warning";
    if (fsResult.passed) {
      passed++;
    } else {
      warnings++;
      warningGates.push({ id: "file_size", label: "File size", output: fsResult.output });
    }
  }

  // Run Coverage regression check
  if (runCoverageCheck) {
    const covResult = await checkCoverage();
    results["coverage_check"] = covResult.passed ? "pass" : "fail";
    if (covResult.passed) {
      passed++;
    } else {
      failed++;
      failedGates.push({ id: "coverage_check", label: "Coverage regression", output: covResult.output });
    }
  }

  // ── Evidence manifest check ─────────────────────────────────────────────
  if (runEvidence) {
    const evResult = checkEvidence();
    results["evidence_check"] = evResult.passed ? "pass" : "fail";
    if (evResult.passed) {
      passed++;
    } else {
      failed++;
      failedGates.push({ id: "evidence_check", label: "Evidence manifest", output: evResult.output });
    }
  }

  // ── Loop engineering metrics check ──────────────────────────────────────
  if (runLoopMetrics) {
    const lmResult = checkLoopMetrics();
    if (lmResult.passed) {
      results["loop_metrics"] = "pass";
      warningGates.push({ id: "loop_metrics", label: "Loop metrics", output: lmResult.output });
    } else {
      results["loop_metrics"] = "fail";
      failedGates.push({ id: "loop_metrics", label: "Loop metrics (rework rate)", output: lmResult.output });
    }
  }

  // ── Write status ────────────────────────────────────────────────────────
  const overallStatus = failed === 0 ? "pass" : "fail";

  const sha = (() => {
    try {
      return execSync("git rev-parse HEAD", { cwd: PROJECT_ROOT, encoding: "utf-8" }).trim();
    } catch {
      return null;
    }
  })();
  const env = process.env.CI ? "ci" : "local";
  const gatesRun = {};
  for (const gate of gatesToRun) {
    const r = results[gate.id];
    gatesRun[gate.id] = {
      status: r === "pass" ? "pass" : r === "warning" ? "warning" : "fail",
      command: gate.cmd,
      exitCode: gateResultsMeta[gate.id]?.exitCode ?? null,
      durationMs: gateResultsMeta[gate.id]?.durationMs ?? null,
      testCount: gateResultsMeta[gate.id]?.testCount ?? null,
      testDelta: gateResultsMeta[gate.id]?.testDelta ?? null,
    };
  }
  for (const id of ["migrations_check", "snapshot_check", "security_check", "file_size", "coverage_check", "evidence_check", "loop_metrics"]) {
    if (results[id]) {
      gatesRun[id] = { status: results[id] === "warning" ? "warning" : results[id], command: null, exitCode: null, durationMs: null };
    }
  }
  const evidence = {
    timestamp: new Date().toISOString(),
    sha,
    env,
    riskLevel: "LOW",
    completionClaim: deriveCompletionClaimFromRun(gatesRun, "LOW", latestArtifactEntry()),
    gatesRun,
  };

  // ── Guard de causa raíz ─────────────────────────────────────────────────
  // Una corrida parcial NO debe pisar la evidencia completa previa.
  const isCompleteRun = runAll || process.env.CI;
  if (isCompleteRun) {
    fs.mkdirSync(VALIDATION_DIR, { recursive: true });
    fs.writeFileSync(EVIDENCE_FILE, JSON.stringify(evidence, null, 2) + "\n");

    const status = {
      status: overallStatus,
      last_validated: new Date().toISOString(),
      gates_passed: passed,
      gates_failed: failed,
      gates_warning: warnings,
      failed_gates: failedGates.map(g => g.id),
      warning_gates: warningGates.map(g => g.id),
      risk_level: "LOW",
      gates_run: Object.keys(gatesRun).filter(id => gatesRun[id].status !== "not-run"),
      test_coverage_delta: gateResultsMeta.unit_tests?.testDelta ?? null,
      message:
        failed === 0 && warnings === 0
          ? `✅ All ${passed} gates passed.`
          : failed === 0 && warnings > 0
            ? `⚠️ All ${passed} gates passed, ${warnings} warning(s): ${warningGates.map(g => `[${g.id}] ${g.label}`).join(", ")}`
            : `❌ ${failed} gate(s) failed, ${warnings} warning(s): ${failedGates.map(g => `[${g.id}] ${g.label}`).join(", ")}. Run /validate for details.`,
    };

    writeStatus(status);
  } else {
    console.log("  ⏭️  Corrida parcial — evidence.json/status.json no actualizados");
  }

  // ── Print summary ──────────────────────────────────────────────────────
  console.log("");
  console.log("  " + "─".repeat(50));
  console.log(`  📋 Results: ${passed} passed, ${failed} failed, ${warnings} warnings`);
  console.log(`  Status: ${overallStatus === "pass" ? "✅ PASS" : "❌ FAIL"}`);
  if (failedGates.length > 0) {
    console.log("");
    console.log("  ⛔ Failed gates (blocking):");
    for (const g of failedGates) {
      console.log(`    [${g.id}] ${g.label}:`);
      console.log(`      ${g.output.split("\n").slice(0, 5).join("\n      ")}`);
    }
  }
  if (warningGates.length > 0) {
    console.log("");
    console.log("  ⚠️  Warnings (non-blocking):");
    for (const g of warningGates) {
      console.log(`    [${g.id}] ${g.label}:`);
      console.log(`      ${g.output.split("\n").slice(0, 5).join("\n      ")}`);
    }
  }
  console.log("  " + "─".repeat(50));
  console.log("");

  process.exit(overallStatus === "pass" ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
