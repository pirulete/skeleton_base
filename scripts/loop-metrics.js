#!/usr/bin/env node
/**
 * loop-metrics.js
 *
 * Acumulador y reporter de métricas del loop de desarrollo (Loop Engineering).
 * Registra, por change/workflow, cuántas iteraciones de rework se necesitaron,
 * cuántos gates fallaron antes de pasar, la duración del loop, y si hubo
 * escalamiento o match de patrones conocidos. El acumulador vive en
 * `.validation/loop-metrics.json`.
 *
 * El schema persistido es un super-set del consumido por el gate
 * `--loop-metrics` del harness (`lib/modules/harness/validate.js`), que solo
 * lee `events[].{iterations, gatesFailed, escalated}`.
 *
 * Uso, salidas y exit codes: `node scripts/loop-metrics.js --help`
 * (HELP de abajo es la única fuente de verdad del CLI).
 */

/* eslint-disable @typescript-eslint/no-require-imports -- script CJS intencional */
const fs = require("fs");
const path = require("path");

const VALIDATION_DIR = path.join(__dirname, "..", ".validation");
// Override vía env (útil para tests y entornos aislados)
const METRICS_FILE = process.env.LOOP_METRICS_FILE || path.join(VALIDATION_DIR, "loop-metrics.json");
// Sesiones de timer pendientes (--start/--finish). Vive junto al acumulador para
// compartir el override de tests, con nombre propio para no contaminar el historial.
const TIMERS_FILE = process.env.LOOP_TIMERS_FILE || path.join(path.dirname(METRICS_FILE), "loop-timers.json");

const HELP = `Usage: node scripts/loop-metrics.js <comando> [opciones]

Comandos:
  --start <change_id>           Inicia el timer del change (persiste en loop-timers.json)
      --module <mod>            Módulo afectado (auth|dashboard|admin|db|infra|marketing|legal)
  --finish <change_id>          Cierra el timer, computa loopDurationMs real y registra el evento
      --iterations <n>          Iteraciones de rework usadas (default 1)
      --gates-failed <n>        Gates que fallaron antes de pasar (default 0)
      --pattern-matches <n>     Patrones conocidos matcheados (default 0)
      --escalated               Marca si hubo escalamiento al humano
      --module <mod>            Módulo afectado (auth|dashboard|admin|db|infra|marketing|legal)
  --record <change_id>          Registra un evento del loop al acumulador (sin timer)
      --iterations <n>          Iteraciones de rework usadas (default 1)
      --gates-failed <n>        Gates que fallaron antes de pasar (default 0)
      --loop-duration-ms <n>    Duración del loop en ms (default 0)
      --pattern-matches <n>     Patrones conocidos matcheados (default 0)
      --escalated               Marca si hubo escalamiento al humano
      --module <mod>            Módulo afectado (auth|dashboard|admin|db|infra|marketing|legal)
  --report [--limit <n>]        Imprime la tendencia del loop (default limit 10)
  --reset                       Vacía el acumulador
  --help                        Muestra esta ayuda

Exit codes:
  0  OK
  1  Error de argumentos / acumulador ilegible

Env overrides:
  LOOP_METRICS_FILE  ruta del acumulador (default .validation/loop-metrics.json)
  LOOP_TIMERS_FILE   ruta de timers (default junto al acumulador)
`;

function readMetrics() {
  try {
    return JSON.parse(fs.readFileSync(METRICS_FILE, "utf-8"));
  } catch {
    return { events: [], createdAt: null, updatedAt: null };
  }
}

function writeMetrics(metrics) {
  fs.mkdirSync(path.dirname(METRICS_FILE), { recursive: true });
  const now = new Date().toISOString();
  metrics.updatedAt = now;
  if (!metrics.createdAt) metrics.createdAt = now;
  fs.writeFileSync(METRICS_FILE, JSON.stringify(metrics, null, 2) + "\n");
}

function parseArgs(argv) {
  const args = {
    command: null,
    changeId: null,
    iterations: 1,
    gatesFailed: 0,
    loopDurationMs: 0,
    patternMatches: 0,
    escalated: false,
    module: null,
    limit: 10,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    const val = argv[i + 1];
    switch (key) {
      case "--start": args.command = "start"; args.changeId = val; i++; break;
      case "--finish": args.command = "finish"; args.changeId = val; i++; break;
      case "--record": args.command = "record"; args.changeId = val; i++; break;
      case "--iterations": args.iterations = Number(val); i++; break;
      case "--gates-failed": args.gatesFailed = Number(val); i++; break;
      case "--loop-duration-ms": args.loopDurationMs = Number(val); i++; break;
      case "--pattern-matches": args.patternMatches = Number(val); i++; break;
      case "--escalated": args.escalated = true; break;
      case "--module": args.module = val; i++; break;
      case "--report": args.command = "report"; break;
      case "--limit": args.limit = Number(val); i++; break;
      case "--reset": args.command = "reset"; break;
      case "--help": case "-h": args.help = true; break;
      default: break;
    }
  }
  return args;
}

/** Evento con defaults; schema super-set del que consume el gate --loop-metrics. */
function recordEvent(opts) {
  if (!opts.changeId) throw new Error("Falta --record <change_id>");
  const metrics = readMetrics();
  const event = {
    changeId: opts.changeId,
    timestamp: new Date().toISOString(),
    iterations: opts.iterations ?? 1,
    gatesFailed: opts.gatesFailed ?? 0,
    loopDurationMs: opts.loopDurationMs ?? 0,
    patternMatches: opts.patternMatches ?? 0,
    escalated: opts.escalated ?? false,
    module: opts.module ?? null,
  };
  metrics.events.push(event);
  writeMetrics(metrics);
  return { event, metrics };
}

function readTimers() {
  try {
    return JSON.parse(fs.readFileSync(TIMERS_FILE, "utf-8"));
  } catch {
    return { pending: {} };
  }
}

function writeTimers(timers) {
  fs.mkdirSync(path.dirname(TIMERS_FILE), { recursive: true });
  fs.writeFileSync(TIMERS_FILE, JSON.stringify(timers, null, 2) + "\n");
}

/** Inicia el timer de un change en loop-timers.json (sobrescribe sesión previa). */
function startTimer(changeId) {
  if (!changeId) throw new Error("Falta --start <change_id>");
  const timers = readTimers();
  const now = new Date().toISOString();
  const overwritten = Boolean(timers.pending && timers.pending[changeId]);
  timers.pending = timers.pending || {};
  timers.pending[changeId] = now;
  writeTimers(timers);
  return { startedAt: now, overwritten };
}

/** Cierra el timer: computa loopDurationMs real, registra el evento y limpia la sesión. */
function finishTimer(changeId, opts = {}) {
  if (!changeId) throw new Error("Falta --finish <change_id>");
  const timers = readTimers();
  const startedAt = timers.pending && timers.pending[changeId];
  if (!startedAt) {
    throw new Error(`No hay --start registrado para "${changeId}". Usa --start antes de --finish.`);
  }
  const durationMs = Math.max(0, Date.now() - Date.parse(startedAt));
  const { event } = recordEvent({ ...opts, changeId, loopDurationMs: durationMs });
  delete timers.pending[changeId];
  writeTimers(timers);
  return { event, durationMs };
}

/** Reporte de tendencia: rework rate, gates fallados, escalamientos y recurrencia por módulo. */
function buildReport(opts) {
  const events = opts.events || readMetrics().events || [];
  const limit = opts.limit ?? 10;
  const recent = events.slice(-limit);
  if (recent.length === 0) return "Sin eventos registrados aún. Usa --record al cerrar cada workflow.";

  const total = events.length;
  const totalIterations = events.reduce((s, e) => s + (e.iterations || 1), 0);
  const reworkRate = total > 0 ? (totalIterations / total).toFixed(2) : "0";
  const totalGatesFailed = events.reduce((s, e) => s + (e.gatesFailed || 0), 0);
  const escalations = events.filter((e) => e.escalated).length;
  const patternHits = events.reduce((s, e) => s + (e.patternMatches || 0), 0);
  const durations = events.filter((e) => e.loopDurationMs > 0).map((e) => e.loopDurationMs);
  const avgDurationMs = durations.length > 0 ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : 0;

  const byModule = {};
  for (const e of events) {
    const m = e.module || "unknown";
    byModule[m] = (byModule[m] || 0) + 1;
  }
  const moduleLines = Object.entries(byModule)
    .sort((a, b) => b[1] - a[1])
    .map(([m, n]) => `  ${m}: ${n} eventos`)
    .join("\n");

  const lines = [
    `📊 Loop Engineering Metrics — ${total} eventos`,
    `  Rework rate (iteraciones/evento): ${reworkRate}`,
    `  Gates fallados antes de pasar: ${totalGatesFailed}`,
    `  Escalamientos al humano: ${escalations}`,
    `  Pattern matches conocidos: ${patternHits}`,
    `  Duración media del loop: ${(avgDurationMs / 1000).toFixed(1)}s`,
    `  Por módulo:`,
    moduleLines || "  (sin módulos)",
    ``,
    `Últimos ${recent.length} eventos:`,
  ];
  for (const e of recent.reverse()) {
    const esc = e.escalated ? " ⚠️escalado" : "";
    const ts = (e.timestamp || "").slice(0, 10) || "????-??-??";
    lines.push(
      `  - ${ts} ${e.changeId} iter=${e.iterations} gatesFail=${e.gatesFailed}${esc}`,
    );
  }
  return lines.join("\n");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(HELP);
    process.exit(0);
  }
  try {
    if (args.command === "start") {
      const { startedAt, overwritten } = startTimer(args.changeId);
      console.log(`⏱️  Timer iniciado: ${args.changeId} (${startedAt})${overwritten ? " — sobreescribe sesión pendiente previa" : ""}`);
    } else if (args.command === "finish") {
      const { event, durationMs } = finishTimer(args.changeId, args);
      console.log(`✅  Evento registrado: ${event.changeId} (iter=${event.iterations}, gatesFail=${event.gatesFailed}, duración=${Math.round(durationMs / 1000)}s)`);
    } else if (args.command === "record") {
      const { event } = recordEvent(args);
      console.log(`✅  Evento registrado: ${event.changeId} (iter=${event.iterations}, gatesFail=${event.gatesFailed})`);
    } else if (args.command === "report") {
      console.log(buildReport({ limit: args.limit }));
    } else if (args.command === "reset") {
      writeMetrics({ events: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
      writeTimers({ pending: {} });
      console.log("🔄  Acumulador de loop metrics vaciado.");
    } else {
      console.error("Comando requerido: --start | --finish | --record | --report | --reset");
      process.exit(1);
    }
  } catch (err) {
    console.error(`❌  ${err.message}`);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = { readMetrics, recordEvent, buildReport, parseArgs, startTimer, finishTimer, readTimers, METRICS_FILE, TIMERS_FILE };
