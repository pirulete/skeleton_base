/**
 * Selección del check `validate` para el gate de CI del post-deploy (G1).
 * Extraído como lógica pura testeable con Jest (CJS, estilo scripts/smoke-lib.js).
 *
 * change_id: 2026-10-30-fix-problems · 2026-10-30-fix-problems-v2 (iteración 2)
 * Incidente: 41128757564 — el gate leía `commits/{sha}/check-runs`, endpoint que
 * NO filtra por rama; con el mismo sha en main + rama-preview, `first` tomó el
 * `failure` de rama-preview y abortó el smoke con deploy sano y CI de main verde.
 * Corrección de diseño (verificada contra la API real): el campo `head_branch`
 * NO existe en los objetos de `check-runs`, así que el filtro ahí daría siempre
 * pending. Se usa la Actions Runs API (`GET /repos/{o}/{r}/actions/runs?
 * head_sha=<SHA>&branch=main`) — sus objetos SÍ traen `head_branch`/`name`/
 * `status`/`conclusion` y el endpoint ya filtra por sha y rama.
 *
 * Iteración 2 (change 2026-10-30-fix-problems-v2) — transporte de stdin:
 * la lectura era `readFileSync(0)`, que sobre un **pipe no-bloqueante cuyo
 * productor aún no escribe** (en CI: `gh api` tarda ~0.5-1s) lanza **EAGAIN**
 * → el `catch` silencioso devolvía `""` → `pending` en los 30 intentos del
 * post-deploy con la CI de main en `success` (incidente 41142366232, sha
 * `c2daa03`). Repro de referencia: `( sleep 1.2; cat payload.json ) | node
 * scripts/select-validate-check.js` → `pending` con la lectura síncrona (3/3),
 * `success` con esta lectura event-based. La lógica de filtro no se tocó.
 *
 * Sin dependencias: solo funciones puras + CLI por stdin/argv.
 *
 * Port byte-fiel de latampay/scripts/select-validate-check.js (sin cambios de
 * lógica) — Fase O, D6. CHANGE_ID: 2026-11-01-tooling-infra
 */
"use strict";

/** Conclusiones que dejan pasar el smoke (el workflow las trata igual). */
const SUCCESS_CONCLUSIONS = ["success", "neutral", "skipped"];

/**
 * Extrae el array de runs desde varios formatos de entrada tolerados.
 * @param {unknown} payload — array de runs, objeto `{ workflow_runs: [...] }`, string JSON o null
 * @returns {Array<Record<string, unknown>>}
 */
function extractRuns(payload) {
  let data = payload;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {
      return [];
    }
  }
  if (Array.isArray(data)) return data;
  if (data && typeof data === "object" && Array.isArray(data.workflow_runs)) {
    return data.workflow_runs;
  }
  return [];
}

/**
 * Elige la conclusión del workflow "CI" de la rama main para un sha.
 * Reglas:
 * - Filtra runs `head_branch === "main"` && `name === "CI"` (el job `validate` es
 *   su único job → la conclusion del run = la del check). Toma el primero de la
 *   lista (la Runs API ordena por created desc → el run más reciente).
 * - Sin run que matchee → "pending".
 * - `status !== "completed"` o conclusión null → "pending".
 * - success/neutral/skipped → "success".
 * - Cualquier otra conclusión (failure|cancelled|timed_out|action_required|
 *   startup_failure|error) → se devuelve en crudo (el workflow hace el case/exit).
 * @param {unknown} payload
 * @returns {string}
 */
function selectValidateConclusion(payload) {
  const runs = extractRuns(payload);
  const ciRun = runs.find((r) => r && r.head_branch === "main" && r.name === "CI");
  if (!ciRun || ciRun.status !== "completed" || !ciRun.conclusion) return "pending";
  return SUCCESS_CONCLUSIONS.includes(ciRun.conclusion) ? "success" : String(ciRun.conclusion);
}

/**
 * Emite SIEMPRE una conclusión con exit 0 (contrato CLI intacto: nunca throw).
 * Única vía de entrada del CLI: `gh api ... | node scripts/select-validate-check.js`.
 *
 * Lectura event-based (fix EAGAIN): se acumulan los chunks en `data` y la
 * conclusión se imprime en `end` — el productor puede tardar (pipe no-bloqueante
 * con bytes aún no escritos). Guard `isTTY` → sin pipe no llega nunca `end`,
 * así que se imprime `pending` y se sale sin colgar. `error` → `pending` (nunca throw).
 * @returns {void}
 */
function runCli() {
  if (process.stdin.isTTY) {
    console.log("pending");
    process.exit(0);
  }
  let acc = "";
  const done = (raw) => {
    console.log(selectValidateConclusion(raw));
    process.exit(0);
  };
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    acc += chunk;
  });
  process.stdin.on("end", () => done(acc));
  process.stdin.on("error", () => done(""));
}

// CLI: imprime SIEMPRE una conclusión (nunca throw) con exit 0 — el case/exit
// real del gate vive en .github/workflows/post-deploy.yml.
if (require.main === module) {
  runCli();
}

module.exports = { extractRuns, selectValidateConclusion };
