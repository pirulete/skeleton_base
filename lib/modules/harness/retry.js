/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Harness Retry-Failed — reanudación de gates de Playwright (api_tests/e2e_tests)
 * desde los tests FALLIDOS de la corrida previa, en vez de la suite completa
 * (Fase 3.3).
 *
 * Convive con `--resume` (que salta los gates en PASS del checkpoint); este
 * módulo decide si un gate en FAIL puede re-ejecutarse con `--last-failed` de
 * Playwright o si debe correr COMPLETO.
 *
 * Fail-closed — solo se muestrea si TODAS las condiciones se cumplen:
 *   1. flag `--retry-failed` activo (parseArgs lo hace implicar `--resume`);
 *   2. el gate es de Playwright (api_tests | e2e_tests);
 *   3. el checkpoint previo lo tiene en `fail` (y el stateHash vigente coincide
 *      con el de la corrida que falló — sidecar sellado con el hash);
 *   4. existe sidecar `.validation/last-run-{api,e2e}.json` sellado con el
 *      stateHash vigente (la captura se hace tras cada corrida; un run KILLED
 *      no lo renueva ⇒ sin sidecar fresco del hash vigente → suite completa);
 *   5. la corrida fallida NO tuvo tests "did not run" — si los hubo,
 *      re-ejecutar solo los fallidos dejaría cobertura hueca;
 *   6. el JSON lista al menos un test fallido.
 *
 * CJS puro (sin IO de red, sin sesión) — patrón de lib/modules/harness/*.
 * Puerto de educ-ate (change 2026-12-04-retry-failed).
 */
"use strict";

const fs = require("fs");
const path = require("path");

/**
 * Estado capturado de una corrida de Playwright (sidecar por gate).
 * @typedef {Object} LastRunSidecar
 * @property {string} stateHash - hash del código vigente al capturar
 * @property {string} gateId
 * @property {number} didNotRun - tests "did not run" de la corrida (hueco de cobertura)
 * @property {string[]} failedTests - ids de tests fallidos (formato Playwright)
 * @property {string|null} status
 * @property {string} at - ISO timestamp
 */

/** Gates de Playwright que admiten reanudación parcial. */
const PLAYWRIGHT_GATES = new Set(["api_tests", "e2e_tests"]);

/**
 * Base de comandos por gate (debe estar CONTENIDA en el cmd de gates.js — el
 * test unit de paridad lo verifica). El retry transforma SOLO esta porción.
 * (La db-latency de Fase 3.3 envuelve el cmd, pero la base sigue siendo
 * subcadena ⇒ el replace funciona igual.)
 */
const PLAYWRIGHT_CMD_BASE = {
  api_tests: "npx playwright test tests/api/ --reporter=list",
  e2e_tests: "npx playwright test tests/e2e/ --reporter=list",
};

/** Sidecar por gate: evita que api y e2e se pisen el estado de `--last-failed`. */
const SIDECAR_FILE = {
  api_tests: "last-run-api.json",
  e2e_tests: "last-run-e2e.json",
};

/**
 * Extrae el conteo de "did not run" del output del gate (el bloque de conteos
 * del list-reporter queda SIEMPRE al final). Ausente ⇒ 0.
 * @param {string} [output]
 * @returns {number}
 */
function parseDidNotRun(output) {
  const m = /(\d+)\s+did not run/.exec(String(output || ""));
  return m ? Number(m[1]) : 0;
}

/**
 * Ruta del sidecar para un gate.
 * @param {string} validationDir
 * @param {string} gateId
 * @returns {string}
 */
function sidecarPath(validationDir, gateId) {
  const file = SIDECAR_FILE[gateId];
  if (!file) throw new Error(`retry-failed: gate sin sidecar definido: ${gateId}`);
  return path.join(validationDir, file);
}

/**
 * Captura el estado de la corrida de Playwright recién terminada en un sidecar
 * sellado con el stateHash vigente.
 *
 * - Lee `test-results/.last-run.json` (lo escribe Playwright al salir).
 * - **Anti-stale**: si el JSON es más viejo que el inicio de esta corrida
 *   (run killed a mitad ⇒ Playwright no lo reescribió), NO se captura — el
 *   sidecar anterior queda intacto.
 * - `didNotRun` se parsea del output del gate (contadores del reporter).
 *
 * @param {{validationDir: string, gateId: string, stateHash: string|null, didNotRun: number, startedAt: number, testResultsDir?: string}} p
 * @returns {boolean} true si el sidecar quedó fresco al salir
 */
function captureLastRun({ validationDir, gateId, stateHash, didNotRun, startedAt, testResultsDir }) {
  if (!PLAYWRIGHT_GATES.has(gateId)) return false;
  if (!stateHash) return false; // sin git verificable no hay garantía de frescura
  const src = path.join(testResultsDir || "test-results", ".last-run.json");
  const target = sidecarPath(validationDir, gateId);
  const fresh = (p) => {
    try {
      const st = fs.statSync(p);
      // 5s de slack por el reloj de escritura del reporter.
      return st.mtimeMs >= startedAt - 5_000 ? p : null;
    } catch {
      return null;
    }
  };
  // Fuente fresca: el JSON default de Playwright; en runs con --last-failed-file
  // Playwright puede escribir directo al sidecar ⇒ se acepta como fuente.
  const source = fresh(src) || fresh(target);
  if (!source) return false; // killed run: nada fresco → sin sidecar nuevo
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(source, "utf-8"));
  } catch {
    return false;
  }
  const payload = {
    stateHash,
    gateId,
    didNotRun: Number(didNotRun) || 0,
    failedTests: Array.isArray(raw.failedTests) ? raw.failedTests : [],
    status: raw.status || null,
    at: new Date().toISOString(),
  };
  fs.mkdirSync(validationDir, { recursive: true });
  const tmp = `${target}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2) + "\n");
  fs.renameSync(tmp, target);
  return true;
}

/**
 * Lee el sidecar de un gate (null si no existe o está malformado).
 * @param {string} validationDir
 * @param {string} gateId
 * @returns {LastRunSidecar|null}
 */
function readSidecar(validationDir, gateId) {
  try {
    return JSON.parse(fs.readFileSync(sidecarPath(validationDir, gateId), "utf-8"));
  } catch {
    return null;
  }
}

/**
 * Decide si un gate puede re-ejecutarse con `--last-failed` (ver Fail-closed
 * del header). Pura: toda la decisión sale de estos inputs.
 *
 * @param {{gateId: string, retryFailed: boolean, stateHash: string|null, prevStatus: string|null, sidecar: LastRunSidecar|null}} p
 *   - prevStatus: status del gate en el checkpoint CARGADO (solo hay sesión
 *     cargada si hubo `--resume`/`--retry-failed` con hash vigente).
 * @returns {{retry: boolean, reason: string}}
 */
function shouldRetryGate({ gateId, retryFailed, stateHash, prevStatus, sidecar }) {
  if (!retryFailed) return { retry: false, reason: "sin-flag" };
  if (!PLAYWRIGHT_GATES.has(gateId)) return { retry: false, reason: "no-playwright" };
  if (prevStatus !== "fail") return { retry: false, reason: prevStatus === "pass" ? "prev-pass" : "sin-previo" };
  if (!sidecar) return { retry: false, reason: "sin-sidecar" };
  if (!stateHash || sidecar.stateHash !== stateHash)
    return { retry: false, reason: "hash-vigente" };
  if ((sidecar.didNotRun || 0) > 0)
    return { retry: false, reason: `did-not-run:${sidecar.didNotRun}` };
  if (!Array.isArray(sidecar.failedTests) || sidecar.failedTests.length === 0)
    return { retry: false, reason: "sin-fallidos" };
  return { retry: true, reason: `${sidecar.failedTests.length} fallido(s)` };
}

/**
 * Transforma el comando base del gate a su variante `--last-failed`.
 * Si la base no contiene el patrón esperado (drift en gates.js), lanza —
 * preferible fallar fuerte antes que correr una suite completa creyendo que
 * se muestrea (el unit test de paridad cubre este caso).
 *
 * @param {string} baseCmd
 * @param {string} gateId
 * @param {string} validationDir
 * @returns {string}
 */
function retryCommand(baseCmd, gateId, validationDir) {
  const base = PLAYWRIGHT_CMD_BASE[gateId];
  if (!base) throw new Error(`retry-failed: gate sin base definida: ${gateId}`);
  if (!baseCmd.includes(base))
    throw new Error(`retry-failed: cmd del gate ${gateId} no contiene la base esperada (¿drift en gates.js?): ${base}`);
  const file = path.join(validationDir, SIDECAR_FILE[gateId]).replace(/\\/g, "/");
  return baseCmd.replace(base, `${base} --last-failed --last-failed-file ${file}`);
}

module.exports = {
  PLAYWRIGHT_GATES,
  PLAYWRIGHT_CMD_BASE,
  SIDECAR_FILE,
  parseDidNotRun,
  sidecarPath,
  captureLastRun,
  readSidecar,
  shouldRetryGate,
  retryCommand,
};
