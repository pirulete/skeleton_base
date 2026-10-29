/**
 * Prueba scripts/loop-metrics.js (port del CLI de Loop Engineering).
 *
 * El módulo resuelve METRICS_FILE/TIMERS_FILE desde env al cargarse, por lo que
 * cada caso crea un accumulator aislado en tmp y lo recarga con isolateModules.
 * Se verifica además el contrato de schema que consume el gate --loop-metrics
 * (lib/modules/harness/validate.js: events[].{iterations, gatesFailed, escalated}).
 */
import * as fs from "fs"
import * as os from "os"
import * as path from "path"
import { spawnSync } from "child_process"

interface LoopMetricsModule {
  readMetrics: () => { events: Array<Record<string, unknown>>; createdAt?: string | null; updatedAt?: string | null }
  recordEvent: (opts: Record<string, unknown>) => { event: Record<string, unknown>; metrics: Record<string, unknown> }
  buildReport: (opts?: { events?: Array<Record<string, unknown>>; limit?: number }) => string
  parseArgs: (argv: string[]) => Record<string, unknown>
  startTimer: (changeId: string) => { startedAt: string; overwritten: boolean }
  finishTimer: (changeId: string, opts?: Record<string, unknown>) => { event: Record<string, unknown>; durationMs: number }
  readTimers: () => { pending: Record<string, string> }
  METRICS_FILE: string
  TIMERS_FILE: string
}

const SCRIPT = path.resolve(__dirname, "..", "..", "scripts", "loop-metrics.js")
const tmpDirs: string[] = []

function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "loop-metrics-test-"))
  tmpDirs.push(dir)
  return dir
}

/** Carga una instancia fresca del módulo apuntando a archivos tmp. */
function loadModule(dir: string): LoopMetricsModule {
  process.env.LOOP_METRICS_FILE = path.join(dir, "loop-metrics.json")
  process.env.LOOP_TIMERS_FILE = path.join(dir, "loop-timers.json")
  let mod: LoopMetricsModule | undefined
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- test CJS
    mod = require(SCRIPT) as LoopMetricsModule
  })
  if (!mod) throw new Error("No se pudo cargar loop-metrics.js")
  return mod
}

/** Ejecuta el CLI con los overrides de env apuntando a un dir tmp. */
function runCli(dir: string, args: string[]) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: "utf-8",
    env: {
      ...process.env,
      LOOP_METRICS_FILE: path.join(dir, "loop-metrics.json"),
      LOOP_TIMERS_FILE: path.join(dir, "loop-timers.json"),
    },
  })
}

afterEach(() => {
  delete process.env.LOOP_METRICS_FILE
  delete process.env.LOOP_TIMERS_FILE
})

afterAll(() => {
  for (const dir of tmpDirs) fs.rmSync(dir, { recursive: true, force: true })
})

describe("parseArgs", () => {
  it("parsea --start con change_id y module", () => {
    const { parseArgs } = loadModule(makeTmpDir())
    const args = parseArgs(["--start", "chg-1", "--module", "infra"]) as Record<string, unknown>
    expect(args.command).toBe("start")
    expect(args.changeId).toBe("chg-1")
    expect(args.module).toBe("infra")
  })

  it("parsea --finish con numéricos y --escalated", () => {
    const { parseArgs } = loadModule(makeTmpDir())
    const args = parseArgs([
      "--finish", "chg-1", "--iterations", "3", "--gates-failed", "2",
      "--pattern-matches", "1", "--escalated",
    ]) as Record<string, unknown>
    expect(args.command).toBe("finish")
    expect(args.iterations).toBe(3)
    expect(args.gatesFailed).toBe(2)
    expect(args.patternMatches).toBe(1)
    expect(args.escalated).toBe(true)
  })

  it("parsea --record con --loop-duration-ms, --report con --limit y --reset/--help", () => {
    const { parseArgs } = loadModule(makeTmpDir())
    expect((parseArgs(["--record", "c", "--loop-duration-ms", "500"]) as Record<string, unknown>).loopDurationMs).toBe(500)
    expect((parseArgs(["--report", "--limit", "5"]) as Record<string, unknown>).limit).toBe(5)
    expect(parseArgs(["--reset"]).command).toBe("reset")
    expect(parseArgs(["--help"]).help).toBe(true)
  })

  it("defaults: iterations=1, gatesFailed=0, escalated=false, module=null", () => {
    const { parseArgs } = loadModule(makeTmpDir())
    const args = parseArgs(["--record", "c"]) as Record<string, unknown>
    expect(args.iterations).toBe(1)
    expect(args.gatesFailed).toBe(0)
    expect(args.escalated).toBe(false)
    expect(args.module).toBe(null)
  })
})

describe("recordEvent", () => {
  it("persiste el evento con defaults y createdAt/updatedAt", () => {
    const mod = loadModule(makeTmpDir())
    const { event, metrics } = mod.recordEvent({ changeId: "chg-1" })
    expect(event.changeId).toBe("chg-1")
    expect(event.iterations).toBe(1)
    expect(event.gatesFailed).toBe(0)
    expect(event.escalated).toBe(false)
    expect(event.module).toBe(null)
    expect(typeof event.timestamp).toBe("string")
    expect(metrics.createdAt).toBeTruthy()
    expect(metrics.updatedAt).toBeTruthy()

    const persisted = JSON.parse(fs.readFileSync(mod.METRICS_FILE, "utf-8"))
    expect(persisted.events).toHaveLength(1)
  })

  it("el schema del evento es compatible con el gate --loop-metrics", () => {
    const mod = loadModule(makeTmpDir())
    mod.recordEvent({ changeId: "chg-1", iterations: 2, gatesFailed: 1, escalated: true })
    const data = JSON.parse(fs.readFileSync(mod.METRICS_FILE, "utf-8"))
    // Campos que consume checkLoopMetrics en lib/modules/harness/validate.js
    const [ev] = data.events
    expect(ev).toEqual(expect.objectContaining({ iterations: 2, gatesFailed: 1, escalated: true }))
    expect(typeof ev.iterations).toBe("number")
    expect(typeof ev.gatesFailed).toBe("number")
    expect(typeof ev.escalated).toBe("boolean")
  })

  it("acumula múltiples eventos", () => {
    const mod = loadModule(makeTmpDir())
    mod.recordEvent({ changeId: "a" })
    mod.recordEvent({ changeId: "b", iterations: 3 })
    expect(mod.readMetrics().events).toHaveLength(2)
  })

  it("sin changeId lanza", () => {
    const { recordEvent } = loadModule(makeTmpDir())
    expect(() => recordEvent({})).toThrow("Falta --record <change_id>")
  })
})

describe("startTimer / finishTimer", () => {
  it("finish computa duración >= 0, registra el evento y limpia la sesión pendiente", () => {
    const mod = loadModule(makeTmpDir())
    mod.startTimer("chg-1")
    const { event, durationMs } = mod.finishTimer("chg-1", { iterations: 2 })
    expect(durationMs).toBeGreaterThanOrEqual(0)
    expect(event.changeId).toBe("chg-1")
    expect(event.iterations).toBe(2)
    expect(event.loopDurationMs).toBe(durationMs)
    expect(mod.readTimers().pending["chg-1"]).toBeUndefined()
    expect(mod.readMetrics().events).toHaveLength(1)
  })

  it("start dos veces sobre escribe la sesión previa", () => {
    const mod = loadModule(makeTmpDir())
    expect(mod.startTimer("chg-1").overwritten).toBe(false)
    expect(mod.startTimer("chg-1").overwritten).toBe(true)
  })

  it("finish sin start lanza error explicativo", () => {
    const mod = loadModule(makeTmpDir())
    expect(() => mod.finishTimer("no-iniciado")).toThrow("No hay --start registrado")
  })

  it("start/finish sin changeId lanzan", () => {
    const mod = loadModule(makeTmpDir())
    expect(() => mod.startTimer("")).toThrow()
    expect(() => mod.finishTimer("")).toThrow()
  })
})

describe("tolerancia a JSON corrupto", () => {
  it("readMetrics con archivo corrupto retorna fallback {events: []}", () => {
    const mod = loadModule(makeTmpDir())
    fs.writeFileSync(mod.METRICS_FILE, "{ corrupto", "utf-8")
    expect(mod.readMetrics().events).toEqual([])
  })

  it("readTimers con archivo corrupto retorna fallback {pending: {}}", () => {
    const mod = loadModule(makeTmpDir())
    fs.writeFileSync(mod.TIMERS_FILE, "no-json", "utf-8")
    expect(mod.readTimers().pending).toEqual({})
  })
})

describe("buildReport", () => {
  it("sin eventos retorna mensaje de no-eventos", () => {
    const { buildReport } = loadModule(makeTmpDir())
    expect(buildReport({ events: [] })).toContain("Sin eventos registrados")
  })

  it("resume rework rate, gates fallados y escalamientos", () => {
    const { buildReport } = loadModule(makeTmpDir())
    const report = buildReport({
      events: [
        { changeId: "a", iterations: 2, gatesFailed: 1, escalated: false, module: "infra" },
        { changeId: "b", iterations: 1, gatesFailed: 0, escalated: true, module: "infra" },
      ],
    })
    expect(report).toContain("2 eventos")
    expect(report).toContain("Rework rate (iteraciones/evento): 1.50")
    expect(report).toContain("Gates fallados antes de pasar: 1")
    expect(report).toContain("Escalamientos al humano: 1")
    expect(report).toContain("infra: 2 eventos")
    expect(report).toContain("b")
  })

  it("respeta --limit sobre los eventos recientes", () => {
    const { buildReport } = loadModule(makeTmpDir())
    const events = Array.from({ length: 5 }, (_, i) => ({ changeId: `chg-${i}`, iterations: 1 }))
    const report = buildReport({ events, limit: 2 })
    expect(report).toContain("Últimos 2 eventos")
  })
})

describe("CLI (exit codes)", () => {
  it("--help sale con exit 0 y muestra Usage", () => {
    const res = runCli(makeTmpDir(), ["--help"])
    expect(res.status).toBe(0)
    expect(res.stdout).toContain("Usage: node scripts/loop-metrics.js")
  })

  it("sin comando sale con exit 1", () => {
    const res = runCli(makeTmpDir(), [])
    expect(res.status).toBe(1)
    expect(res.stderr).toContain("Comando requerido")
  })

  it("--finish sin --start previo sale con exit 1", () => {
    const res = runCli(makeTmpDir(), ["--finish", "sin-start"])
    expect(res.status).toBe(1)
    expect(res.stderr).toContain("No hay --start registrado")
  })

  it("flujo --start → --finish → --report → --reset sale con exit 0", () => {
    const dir = makeTmpDir()
    expect(runCli(dir, ["--start", "cli-flujo"]).status).toBe(0)
    const finish = runCli(dir, ["--finish", "cli-flujo", "--iterations", "2", "--module", "infra"])
    expect(finish.status).toBe(0)
    expect(finish.stdout).toContain("cli-flujo")

    const report = runCli(dir, ["--report"])
    expect(report.status).toBe(0)
    expect(report.stdout).toContain("Loop Engineering Metrics")

    const reset = runCli(dir, ["--reset"])
    expect(reset.status).toBe(0)
    const data = JSON.parse(fs.readFileSync(path.join(dir, "loop-metrics.json"), "utf-8"))
    expect(data.events).toEqual([])
  })

  it("--record sin timer también registra el evento (exit 0)", () => {
    const dir = makeTmpDir()
    const res = runCli(dir, ["--record", "sin-timer", "--loop-duration-ms", "100"])
    expect(res.status).toBe(0)
    const data = JSON.parse(fs.readFileSync(path.join(dir, "loop-metrics.json"), "utf-8"))
    expect(data.events[0].loopDurationMs).toBe(100)
  })
})
