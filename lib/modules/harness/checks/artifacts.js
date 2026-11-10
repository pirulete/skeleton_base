/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Harness Check: Artifact completeness.
 * CJS para compatibilidad con Jest y harness.
 *
 * N1: el selector vive en evidence.js (`selectArtifactEntry`) — una sola fuente
 * de verdad, compartida con `completionClaim` (A3). Antes este check elegía con
 * `.sort().reverse()` sobre TODOS los dirs (`sync` ganaba lexicográficamente) y
 * retornaba `passed:true` en sus 4 ramas (gate no-op).
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { selectArtifactEntry } = require("../evidence.js");

const EXPECTED_FILES = ["90-metrics.json", "91-gate-results.json", "evidence-manifest.json"];

function checkArtifacts(projectRoot) {
  process.stdout.write(`  ⏳ Artifact completeness... `);
  const artifactsDir = path.join(projectRoot, "production_artifacts");

  // Repo sin production_artifacts/: comportamiento preservado (skip).
  if (!fs.existsSync(artifactsDir)) {
    process.stdout.write("⚠️  (no artifacts directory — skipping)\n");
    return { passed: true, output: "No production_artifacts directory found" };
  }

  const selection = selectArtifactEntry(artifactsDir);

  // CHANGE_ID pedido que no existe como change dir fechado ⇒ falla (no skip).
  if (selection.missingRequested) {
    process.stdout.write(`❌ (CHANGE_ID="${selection.requested}" not found)\n`);
    return {
      passed: false,
      output: `CHANGE_ID="${selection.requested}" no existe como change dir (YYYY-MM-DD-*) en production_artifacts/.`,
    };
  }

  // Sin change dirs fechados ⇒ skip (repos sin cambios en curso).
  if (!selection.entry) {
    process.stdout.write("⚠️  (no dated change dirs — skipping)\n");
    return { passed: true, output: "No dated change dirs (YYYY-MM-DD-*) found in production_artifacts/" };
  }

  const entry = selection.entry;
  const entryDir = path.join(artifactsDir, entry);
  const missing = EXPECTED_FILES.filter(f => !fs.existsSync(path.join(entryDir, f)));
  const present = EXPECTED_FILES.filter(f => fs.existsSync(path.join(entryDir, f)));

  if (missing.length > 0) {
    process.stdout.write(`❌ (${present.length}/${EXPECTED_FILES.length} in ${entry})\n`);
    return {
      passed: false,
      output: `Change dir "${entry}": missing ${missing.join(", ")}. Expected: ${EXPECTED_FILES.join(", ")}`,
    };
  }

  process.stdout.write(`✅ (${entry}: ${EXPECTED_FILES.length}/${EXPECTED_FILES.length} files)\n`);
  return { passed: true, output: `${entry}: all expected artifact files present` };
}

module.exports = { checkArtifacts };
