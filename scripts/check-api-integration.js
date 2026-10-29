#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * check-api-integration.js — CLI del gate api_integration: reporta specs con
 * >80% tests guard-only. Toda la lógica vive en lib/modules/harness/api-integration.js.
 * Root: env API_TESTS_ROOT (default tests/api). Exit 0 OK / 1 con warnings.
 */
"use strict";

const path = require("path");
const { findGuardOnlyFiles } = require("../lib/modules/harness/api-integration.js");

const root = process.env.API_TESTS_ROOT || "tests/api";
const rootDir = path.resolve(__dirname, "..", root);
const warnings = findGuardOnlyFiles(rootDir);

if (warnings.length > 0) {
  console.log(`⚠️  ${warnings.length} archivo(s) con >80% tests guard-only:`);
  for (const w of warnings) {
    console.log(`  - ${root}/${w.file}: ${w.guardTests}/${w.totalTests} (${w.ratio})`);
  }
  console.log("Nota: Los archivos *-happy.spec.ts con tests reales no generan warning.");
  process.exit(1);
}

console.log("✅ Todos los archivos API tienen tests happy-path suficientes.");
process.exit(0);
