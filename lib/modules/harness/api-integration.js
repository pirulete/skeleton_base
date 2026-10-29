/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * API Integration — lógica pura del gate api_integration (CJS testeable).
 *
 * Descubre recursivamente los specs de API y detecta archivos con >80% de
 * tests guard-only (aserciones 401/403). Exención por convención (AGENTS.md):
 * basename que matchea /guard/i queda fuera del ratio, porque existe para
 * cubrir guards y se empareja con un *-happy.spec.ts.
 */
"use strict";

const fs = require("fs");
const path = require("path");

/** Aserción guard: status()).toBe(401) o status()).toBe(403). */
const GUARD_ASSERTION_RE = /status\(\)\)\.toBe\(40[13]\)/g;
/** Llamadas a test( como proxy de total de tests del archivo. */
const TEST_CALL_RE = /test\(/g;
/** Basename exento del ratio por convención guard/happy pairing. */
const GUARD_FILE_EXEMPT_RE = /guard/i;
/** Umbral estricto: ratio > 0.8 dispara warning (80% exacto pasa). */
const RATIO_THRESHOLD = 0.8;

/** Descubre recursivamente los specs `*.spec.ts` bajo rootDir (rutas relativas ordenadas). */
function scanApiTests(rootDir) {
  if (!fs.existsSync(rootDir)) return [];
  const results = [];
  const walk = (rel) => {
    const dir = path.join(rootDir, rel);
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const entryRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(entryRel);
      } else if (entry.name.endsWith(".spec.ts")) {
        results.push(entryRel);
      }
    }
  };
  walk("");
  return results.sort();
}

/** Cuenta guards (401/403) vs total de tests y clasifica guard-heavy. */
function classifyFile(content) {
  const guardTests = (content.match(GUARD_ASSERTION_RE) || []).length;
  const totalTests = (content.match(TEST_CALL_RE) || []).length;
  const ratio = totalTests > 0 ? guardTests / totalTests : 0;
  return {
    guardTests,
    totalTests,
    ratio,
    isGuardHeavy: totalTests > 0 && ratio > RATIO_THRESHOLD,
  };
}

/** Specs con >80% guard-only (warnings del gate), exentos los basename /guard/i. */
function findGuardOnlyFiles(rootDir) {
  const warnings = [];
  for (const file of scanApiTests(rootDir)) {
    if (GUARD_FILE_EXEMPT_RE.test(path.basename(file))) continue;
    const content = fs.readFileSync(path.join(rootDir, file), "utf-8");
    const result = classifyFile(content);
    if (result.isGuardHeavy) {
      warnings.push({
        file,
        guardTests: result.guardTests,
        totalTests: result.totalTests,
        ratio: (result.ratio * 100).toFixed(0) + "%",
      });
    }
  }
  return warnings;
}

module.exports = { scanApiTests, classifyFile, findGuardOnlyFiles };
