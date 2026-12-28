/**
 * Harness Gates Registry — definición declarativa de todos los validation gates.
 * Portado desde StreetMove y adaptado a los gates del skeleton (13 gates; el
 * gate `mutation` es opt-in: solo con --mutation o auto-trigger en HIGH risk).
 * CJS para compatibilidad con Jest y harness.
 */
"use strict";

/**
 * Gates de comando que se ejecutan via spawn.
 * Cada gate tiene: id, label, cmd, severity, optional?, timeout?
 * Timeouts espejo del monolito scripts/validate-harness.js (paridad de comportamiento).
 */
const COMMAND_GATES = [
  { id: "typecheck", label: "TypeScript", cmd: "npx tsc --noEmit", severity: "error" },
  { id: "lint", label: "Lint", cmd: "pnpm run lint", severity: "warning" },
  { id: "unit_tests", label: "Unit Tests", cmd: 'bash -c \'set -o pipefail; pnpm run test:unit 2>&1 | tail -40\'', severity: "error", timeout: 600_000 },
  // Fase L (D5): gates honestos — pipefail (el exit real de Playwright no se
  // pierde en el pipe a tail), severity error (un test roto detiene el checklist)
  // y timeout 300 s (default 120 s no cubre una suite Playwright completa).
  // CI (ci.yml) jamás invoca --api/--e2e como gate → el flip no afecta CI.
  // F0.0 (F1/F2): el webServer de playwright.config.ts arranca el server
  // (`npx next build && pnpm run start`) → el presupuesto incluye el build
  // (~2 min) + la suite real (API 3.4 min paralela, 13 min serial; E2E ~1.5 min).
  // Fase 3.3: precheck de latencia DB antes de la suite. exit 3 (DB degradada)
  // → se SALTA con warning (una suite a RTT alto no completa en su timeout);
  // exit 1 (DATABASE_URL puesta pero inaccesible) → falla; exit 0 (sana o sin
  // DATABASE_URL) → corre la suite normalmente.
  { id: "api_tests", label: "API Tests", cmd: 'bash -c \'set -o pipefail; node scripts/db-latency.js; rc=$?; if [ $rc -eq 3 ]; then echo "⚠️ [api_tests] DB degradada (ver [db-latency] arriba) — suite saltada con warning; CI ejecuta tests/api/ como señal independiente"; exit 0; elif [ $rc -ne 0 ]; then exit $rc; fi; npx playwright test tests/api/ --reporter=list 2>&1 | tail -30\'', severity: "error", timeout: 1_200_000 },
  { id: "e2e_tests", label: "E2E Tests", cmd: 'bash -c \'set -o pipefail; npx playwright test tests/e2e/ --reporter=list 2>&1 | tail -30\'', severity: "error", timeout: 600_000 },
  { id: "build", label: "Build", cmd: "npx next build", severity: "error", timeout: 1_200_000 },
  // A1/N4: gates honestos — el exit real de gitleaks/pnpm audit no se pierde en
  // el pipe a tail (mismo defecto y mismo patrón de fix que api_tests/e2e_tests).
  { id: "secrets", label: "Secrets (gitleaks)", cmd: "bash -c 'set -o pipefail; pnpm run security:secrets 2>&1 | tail -20'", severity: "error" },
  { id: "sast", label: "SAST (semgrep)", cmd: "pnpm run security:sast 2>&1 && echo '---JSON-REPORT---' && cat .validation/semgrep-report.json", severity: "warning" },
  { id: "api_integration", label: "API Integration Tests", cmd: "node scripts/check-api-integration.js", severity: "warning" },
  { id: "code_review", label: "Code Review (OCR)", cmd: "node scripts/ocr-review.js 2>&1", severity: "warning" },
  // N4: pipefail — el HIGH real de `pnpm audit` no se pierde en el pipe a tail.
  // A2: el waiver de zod (CVE-2023-54404) fue eliminado con la migración a
  // zod@4.6.7 (2026-11-11); package.json ya no declara ignoreCves.
  { id: "audit_deps", label: "Dependencies Audit", cmd: "bash -c 'set -o pipefail; pnpm run security:deps 2>&1 | tail -30'", severity: "error" },
  { id: "env_vars", label: "Env Vars", cmd: "node scripts/check-env-vars.js 2>&1", severity: "warning" },
  // Opt-in + auto-trigger en HIGH risk (ver validate.js): NO corre en --all por
  // defecto (parseArgs lo excluye salvo --mutation) — un run completo dura 30-60 min.
  // Stryker v10: el config es argumento POSICIONAL (no existe --config).
  // pipefail: el exit real de stryker no se pierde en el pipe a tail (patrón Fase L).
  { id: "mutation", label: "Mutation Testing (Stryker)", cmd: "bash -c 'set -o pipefail; npx stryker run stryker.conf.mjs 2>&1 | tail -50'", severity: "warning", timeout: 3_600_000 },
];

/**
 * Mapa de flags CLI → gate IDs.
 */
const FLAG_TO_GATE = {
  "--typecheck": "typecheck",
  "--lint": "lint",
  "--tests": "unit_tests",
  "--api": "api_tests",
  "--e2e": "e2e_tests",
  "--build": "build",
  "--secrets": "secrets",
  "--sast": "sast",
  "--api-integration": "api_integration",
  "--code-review": "code_review",
  "--audit-deps": "audit_deps",
  "--env-vars": "env_vars",
  "--mutation": "mutation",
};

/**
 * Mapa de flags CLI → check names (extra checks, no command gates).
 */
const FLAG_TO_CHECK = {
  "--features": "features_check",
  "--migrations": "migrations_check",
  "--snapshot": "snapshot_check",
  "--docs": "docs_check",
  "--artifacts": "artifact_completeness",
  "--security": "security_check",
  "--evidence": "evidence_check",
  "--risk-policy": "risk_policy",
  "--coverage": "coverage_check",
  "--file-size": "file_size",
  "--loop-metrics": "loop_metrics",
};

module.exports = { COMMAND_GATES, FLAG_TO_GATE, FLAG_TO_CHECK };