/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Harness Checkpoint — retoma de corridas (`--resume`) (Fase 3.1).
 *
 * Motivo: un `--all` completo dura decenas de minutos y **solo escribía
 * `status.json` al final** — un timeout/kill a mitad (patrón "procesos node
 * huérfanos") perdía TODO el progreso y obligaba a reiniciar desde cero
 * (incidente real en educ-ate: 60 min perdidos el 2026-11-25).
 *
 * Diseño:
 * - Tras **cada** gate se escribe `.validation/checkpoint.json` (atómico:
 *   tmp + rename) ⇒ un kill conserva los gates ya completados.
 * - `--resume` reusa los gates **cacheables** cuyo `stateHash` coincide.
 *   `stateHash` = hash del contenido de los archivos cambiados (excluyendo
 *   `.validation/` y `production_artifacts/`, que cambian en cada corrida sin
 *   tocar código).
 * - **Fail-closed**: sin flag, sin git, sin checkpoint o con código distinto ⇒
 *   corrida completa byte-idéntica al comportamiento previo.
 * - Evidencia honesta: los gates reusados quedan marcados `cached: true` con su
 *   `completedAt` original en `evidence.json`.
 *
 * Puerto simplificado de educ-ate (sin locks de DB ni cadena de fondo: son la
 * Fase 4 de coordinación multi-sesión). CJS para compatibilidad con Jest.
 */
"use strict";

const crypto = require("crypto");
const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const { runGate } = require("./runner.js");
const {
  shouldRetryGate,
  retryCommand,
  captureLastRun,
  readSidecar,
  parseDidNotRun,
} = require("./retry.js");

const CHECKPOINT_VERSION = 1;
const CHECKPOINT_FILE = "checkpoint.json";

/**
 * Gates cacheables: coste REAL medido (≥5 s) y deterministas dado el mismo
 * código. Los checks baratos (fs/estado, <1 s) siempre se re-ejecutan.
 * (typecheck, lint, unit, api, e2e, build, secrets, sast, audit_deps son los
 * que dominan la duración de un `--all`.)
 */
const CACHEABLE_GATES = new Set([
  "typecheck", "lint", "unit_tests", "api_tests", "e2e_tests",
  "build", "secrets", "sast", "audit_deps",
]);

/** Archivos que cambian en CADA corrida sin tocar código → fuera del stateHash. */
const STATE_EXCLUDE_PREFIXES = [".validation/", "production_artifacts/"];

function isStateFile(file) {
  return STATE_EXCLUDE_PREFIXES.some((prefix) => file.startsWith(prefix));
}

function hashFileContent(projectRoot, relPath) {
  try {
    return crypto
      .createHash("sha256")
      .update(fs.readFileSync(path.join(projectRoot, relPath)))
      .digest("hex")
      .slice(0, 16);
  } catch {
    return "gone"; // borrado/renombrado en el working tree
  }
}

/**
 * Hash del estado de código que justifica reusar resultados.
 * - Exige git verificable: sin `git rev-parse --verify HEAD` no hay forma de
 *   saber si cambió algo ⇒ `null` (y `createSession` no retoma).
 * - Incluye el **contenido** de cada archivo cambiado: si solo cambió la lista
 *   de rutas, un `edit` posterior al checkpoint no pasaría desapercibido.
 * @param {string} projectRoot
 * @param {string[]} changedFiles de `getChangedFiles(riskBaseRef)`
 * @returns {string|null}
 */
function computeStateHash(projectRoot, changedFiles) {
  try {
    execSync("git rev-parse --verify HEAD", { cwd: projectRoot, stdio: ["pipe", "pipe", "pipe"] });
  } catch {
    return null;
  }
  const files = [...new Set(changedFiles || [])].filter((f) => !isStateFile(f)).sort();
  const payload = files.map((f) => `${f}:${hashFileContent(projectRoot, f)}`).join("\n");
  return crypto.createHash("sha256").update(payload).digest("hex");
}

function checkpointPath(validationDir) {
  return path.join(validationDir, CHECKPOINT_FILE);
}

function readCheckpoint(validationDir) {
  try {
    const cp = JSON.parse(fs.readFileSync(checkpointPath(validationDir), "utf-8"));
    return cp && cp.version === CHECKPOINT_VERSION && cp.gates ? cp : null;
  } catch {
    return null;
  }
}

/** Escritura atómica: tmp + rename ⇒ un kill a mitad nunca deja JSON a medias. */
function writeCheckpoint(validationDir, checkpoint) {
  const target = checkpointPath(validationDir);
  const tmp = `${target}.tmp`;
  fs.mkdirSync(validationDir, { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(checkpoint, null, 2) + "\n");
  fs.renameSync(tmp, target);
}

/**
 * Prepara la sesión de retoma (siempre imprime el motivo para que el usuario
 * sepa por qué sí/no reusó).
 * @param {{validationDir: string, projectRoot: string, resume?: boolean, changedFiles?: string[], printer?: (s: string) => void}} opts
 */
function createSession({ validationDir, projectRoot, resume = false, changedFiles = [], printer }) {
  const out = printer || ((s) => process.stdout.write(s));
  const stateHash = computeStateHash(projectRoot, changedFiles);
  let data = null;

  if (resume) {
    if (!stateHash) {
      out("  ↩️  --resume: git no verificable → corrida completa\n");
    } else {
      const cp = readCheckpoint(validationDir);
      if (!cp) out("  ↩️  --resume: sin checkpoint previo → corrida completa\n");
      else if (cp.stateHash !== stateHash) out("  ↩️  --resume: el código cambió desde la corrida previa → corrida completa\n");
      else {
        data = cp;
        const n = Object.keys(cp.gates).length;
        out(`  ↩️  --resume: checkpoint vigente de ${cp.updatedAt} (${n} gate(s) registrados) — se reusan los cacheables con hash igual\n`);
      }
    }
  }

  // Snapshot congelado del checkpoint CARGADO: `prev()` siempre refleja el
  // estado de la corrida previa, sin contaminarse con los `record()` de ESTA.
  const loaded = data ? { ...data.gates } : {};
  const gates = { ...loaded };
  return {
    resume: Boolean(data),
    stateHash,
    /** @param {string} gateId @returns {string|null} status del gate en el checkpoint CARGADO */
    prev(gateId) {
      return loaded[gateId] ? loaded[gateId].status || null : null;
    },
    /** @param {string} gateId */
    canReuse(gateId) {
      return Boolean(data) && CACHEABLE_GATES.has(gateId) && gates[gateId] && gates[gateId].status === "pass";
    },
    /**
     * Registra un gate ejecutado y persiste el checkpoint (siempre, aunque el
     * run no sea `--resume`: la próxima corrida podrá reusarlo).
     *
     * **Merge, no replace**: en una corrida sin `--resume` `gates` arranca
     * vacío, así que un write a secas PISARÍA el checkpoint de una corrida
     * completa con solo los gates de ESTA (las corridas parciales `--api` /
     * `--features` destruirían el progreso y el `--resume` posterior
     * re-ejecutaría todo). Se mergea con lo previo cuando el `stateHash`
     * coincide; con hash distinto o sin previo se reemplaza (fail-closed).
     * @param {string} gateId
     * @param {{passed: boolean, exitCode?: number|null, durationMs?: number|null, testCount?: number|null, testDelta?: number|null}} result
     */
    record(gateId, result) {
      gates[gateId] = {
        status: result.passed ? "pass" : "fail",
        exitCode: result.exitCode ?? null,
        durationMs: result.durationMs ?? null,
        testCount: result.testCount ?? null,
        testDelta: result.testDelta ?? null,
        completedAt: new Date().toISOString(),
      };
      if (!stateHash) return;
      const prev = readCheckpoint(validationDir);
      const merged = prev && prev.stateHash === stateHash ? { ...prev.gates, ...gates } : gates;
      writeCheckpoint(validationDir, {
        version: CHECKPOINT_VERSION,
        stateHash,
        updatedAt: gates[gateId].completedAt,
        gates: merged,
      });
    },
    /** Entrada original (completedAt/durationMs/testCount/testDelta) para la evidencia. */
    entryFor(gateId) {
      return gates[gateId] || null;
    },
  };
}

/**
 * Ejecuta la secuencia de gates de comando en orden, con reuso por checkpoint
 * cuando la sesión lo permite, registrando cada gate en el checkpoint.
 * (Simplificación sobre educ-ate: secuencial puro — sin cadena de fondo ni
 * lock de DB, que pertenecen a la Fase 4 de coordinación multi-sesión.)
 *
 * @param {{gateObjs: object[], validationDir: string, session: object, runner?: Function, retryFailed?: boolean}} opts
 * @returns {Promise<{results: object, gateResultsMeta: object, cachedGates: object, passed: number, failed: number, warnings: number, failedGates: object[], warningGates: object[]}>}
 */
async function executeGateSequence({ gateObjs, validationDir, session, runner, retryFailed = false }) {
  const run = runner || runGate;
  const results = {};
  const gateResultsMeta = {};
  const cachedGates = {};
  const counters = { passed: 0, failed: 0, warnings: 0, failedGates: [], warningGates: [] };

  const apply = (gate, result, cachedAt) => {
    results[gate.id] = result.passed ? "pass" : "fail";
    gateResultsMeta[gate.id] = {
      // cmd EJECUTADO (con --last-failed si hubo retry) — evidencia honesta:
      // un run muestreado se distingue de uno completo en evidence.json.
      command: result.command ?? gate.cmd,
      exitCode: result.exitCode ?? null,
      durationMs: result.durationMs ?? null,
      testCount: result.testCount ?? null,
      testDelta: result.testDelta ?? null,
    };
    if (cachedAt) cachedGates[gate.id] = cachedAt;
    if (result.passed) { counters.passed++; return; }
    if (gate.severity === "warning") {
      counters.warnings++;
      counters.warningGates.push({ id: gate.id, label: gate.label, output: result.output });
    } else {
      counters.failed++;
      counters.failedGates.push({ id: gate.id, label: gate.label, output: result.output });
    }
  };

  const reuse = (gate) => {
    const entry = session.entryFor(gate.id);
    const cachedAt = entry?.completedAt || null;
    process.stdout.write(`  ↩️  ${gate.label}... reusado del checkpoint (${cachedAt || "s/f"})\n`);
    // durationMs/testCount/testDelta originales: la evidencia de un gate
    // reusado conserva sus números reales (p. ej. test_coverage_delta).
    apply(gate, {
      passed: true,
      output: "cached",
      exitCode: entry?.exitCode ?? 0,
      durationMs: entry?.durationMs ?? null,
      testCount: entry?.testCount ?? null,
      testDelta: entry?.testDelta ?? null,
    }, cachedAt);
  };

  for (const gate of gateObjs) {
    if (session.canReuse(gate.id)) {
      reuse(gate);
      continue;
    }

    // --retry-failed (Fase 3.3): gates de Playwright en FAIL previo →
    // re-ejecuta SOLO los tests fallidos vía --last-failed (fail-closed en
    // retry.js: stateHash vigente, sidecar fresco, sin "did not run").
    // Cualquier duda ⇒ suite completa.
    let effectiveGate = gate;
    if (retryFailed) {
      const decision = shouldRetryGate({
        gateId: gate.id,
        retryFailed,
        stateHash: session.stateHash || null,
        prevStatus: session.prev(gate.id),
        sidecar: readSidecar(validationDir, gate.id),
      });
      if (decision.retry) {
        try {
          effectiveGate = { ...gate, cmd: retryCommand(gate.cmd, gate.id, validationDir) };
          process.stdout.write(
            `  🔁 ${gate.label}: re-ejecutando solo ${decision.reason} de la corrida previa (--last-failed)\n`
          );
        } catch (err) {
          // Drift de gates.js u otro error → NO muestrear: suite completa.
          process.stdout.write(
            `  ⚠️  ${gate.label}: retry no aplicable (${err.message}) → suite completa\n`
          );
        }
      }
    }

    const startedAt = Date.now();
    const result = await run(effectiveGate, validationDir);
    // Sidecar SIEMPRE tras un gate de Playwright (pass/fail): sellado con el
    // stateHash; un run killed no renueva el JSON ⇒ sin sidecar fresco la
    // próxima corrida corre completa (fail-closed). Best-effort.
    try {
      captureLastRun({
        validationDir,
        gateId: gate.id,
        stateHash: session.stateHash || null,
        didNotRun: parseDidNotRun(result.output),
        startedAt,
      });
    } catch { /* sin sidecar la próxima corre completa */ }
    session.record(gate.id, result);
    apply(gate, result);
  }

  return { results, gateResultsMeta, cachedGates, ...counters };
}

module.exports = {
  CACHEABLE_GATES,
  computeStateHash,
  readCheckpoint,
  writeCheckpoint,
  createSession,
  executeGateSequence,
};
