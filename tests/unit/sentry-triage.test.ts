/**
 * Tests de scripts/sentry-triage.js (port del triage Sentry de StreetMove).
 *
 * Cubre la lógica pura (parseo del payload, severidad, perfil sugerido,
 * reporte markdown/JSON y CLI args) con fixtures en memoria — SIN red: el
 * fetch se inyecta con un doble falso. Los tests de CLI solo ejercitan
 * `--help` y la validación de env vars (salen antes de tocar la API).
 */
import * as path from "path"
import { spawnSync } from "child_process"
import {
  suggestProfile,
  classifySeverity,
  extractRoute,
  statsPeriodFor,
  parseIssues,
  formatReport,
  buildJsonReport,
  parseArgs,
  missingEnv,
  fetchSentryIssues,
} from "../../scripts/sentry-triage"

const SCRIPT = path.resolve(__dirname, "..", "..", "scripts", "sentry-triage.js")
const REF_DATE = "2026-12-27T00:00:00Z"

type SentryIssue = Record<string, unknown>

function issue(overrides: SentryIssue = {}): SentryIssue {
  return {
    id: "1",
    shortId: "SK-1",
    title: "TypeError: Cannot read property",
    culprit: "/api/auth/signin",
    level: "error",
    count: "150",
    lastSeen: "2026-12-26T10:00:00Z",
    permalink: "https://sentry.io/issues/1",
    ...overrides,
  }
}

/** Env sin las vars de Sentry (para probar la validación de configuración). */
function envWithoutSentry(): NodeJS.ProcessEnv {
  const env = { ...process.env }
  delete env.SENTRY_AUTH_TOKEN
  delete env.SENTRY_ORG
  delete env.SENTRY_PROJECT
  return env
}

describe("suggestProfile", () => {
  it("mapea rutas /api/admin/* a admin-engineer", () => {
    expect(suggestProfile("/api/admin/users")).toBe("admin-engineer")
    expect(suggestProfile("/api/admin/marketing/pages")).toBe("admin-engineer")
  })

  it("mapea rutas auth a auth-security (también si 'auth' aparece en el título)", () => {
    expect(suggestProfile("/api/auth/signin")).toBe("auth-security")
    expect(suggestProfile("Error in auth flow")).toBe("auth-security")
  })

  it("mapea cron/webhooks a db-engineer", () => {
    expect(suggestProfile("/api/cron/backup")).toBe("db-engineer")
    expect(suggestProfile("webhook handler failed")).toBe("db-engineer")
  })

  it("todo lo demás (dashboard/público) a app-engineer y null a unknown", () => {
    expect(suggestProfile("/api/user/avatar")).toBe("app-engineer")
    expect(suggestProfile("/")).toBe("app-engineer")
    expect(suggestProfile(null)).toBe("unknown")
    expect(suggestProfile("")).toBe("unknown")
  })
})

describe("classifySeverity", () => {
  it("fatal → critical sin mirar frecuencia", () => {
    expect(classifySeverity({ level: "fatal", count: "1" })).toBe("critical")
  })

  it("error con >=100 ocurrencias → high", () => {
    expect(classifySeverity({ level: "error", count: "150" })).toBe("high")
  })

  it("error con >=10 → medium, y <10 → low", () => {
    expect(classifySeverity({ level: "error", count: "20" })).toBe("medium")
    expect(classifySeverity({ level: "error", count: "9" })).toBe("low")
  })

  it("sin level/count → low (defaults defensivos)", () => {
    expect(classifySeverity({})).toBe("low")
    expect(classifySeverity(undefined as unknown as SentryIssue)).toBe("low")
  })
})

describe("extractRoute", () => {
  it("usa culprit si existe", () => {
    expect(extractRoute({ culprit: "/api/user/avatar" })).toBe("/api/user/avatar")
  })

  it("fallback a title y null → string vacío", () => {
    expect(extractRoute({ title: "Error in route" })).toBe("Error in route")
    expect(extractRoute(null)).toBe("")
  })
})

describe("statsPeriodFor", () => {
  it("días <= 1 o inválidos → 24h; >= 2 → Nd", () => {
    expect(statsPeriodFor(1)).toBe("24h")
    expect(statsPeriodFor(0.5)).toBe("24h")
    expect(statsPeriodFor(Number.NaN)).toBe("24h")
    expect(statsPeriodFor(7)).toBe("7d")
    expect(statsPeriodFor(30)).toBe("30d")
  })
})

describe("parseIssues", () => {
  it("payload no-array → [] (nunca lanza)", () => {
    expect(parseIssues(null)).toEqual([])
    expect(parseIssues(undefined)).toEqual([])
    expect(parseIssues("{}")).toEqual([])
    expect(parseIssues(42)).toEqual([])
  })

  it("filtra por la ventana --days usando lastSeen respecto a refDate", () => {
    const data = [
      issue({ id: "reciente", lastSeen: "2026-12-26T10:00:00Z" }),
      issue({ id: "viejo", lastSeen: "2026-11-01T10:00:00Z" }),
    ]
    expect(parseIssues(data, { days: 7, refDate: REF_DATE }).map((i) => i.id)).toEqual(["reciente"])
    // Con ventana amplia el viejo también entra
    expect(parseIssues(data, { days: 90, refDate: REF_DATE })).toHaveLength(2)
  })

  it("ordena por frecuencia (count desc) y respeta --limit", () => {
    const data = [
      issue({ id: "poco", count: "3" }),
      issue({ id: "mucho", count: "500" }),
      issue({ id: "medio", count: "42" }),
    ]
    const all = parseIssues(data, { days: 7, limit: 10, refDate: REF_DATE })
    expect(all.map((i) => i.id)).toEqual(["mucho", "medio", "poco"])
    expect(parseIssues(data, { days: 7, limit: 2, refDate: REF_DATE })).toHaveLength(2)
  })

  it("conserva issues sin lastSeen utilizable y descarta entradas no-objeto", () => {
    const data = [issue({ id: "sin-vista", lastSeen: undefined }), null, "basura"]
    const result = parseIssues(data, { days: 7, refDate: REF_DATE })
    expect(result).toHaveLength(1)
    expect(result[0].id).toBe("sin-vista")
  })

  it("defaults: days=7, limit=20", () => {
    const data = Array.from({ length: 25 }, (_, i) => issue({ id: `${i}`, count: `${i}` }))
    expect(parseIssues(data, { refDate: REF_DATE })).toHaveLength(20)
  })
})

describe("formatReport", () => {
  it("tabla con severidad, ruta, ocurrencias y perfil sugerido", () => {
    const md = formatReport([issue()], { generatedAt: "2026-12-27T00:00:00.000Z" })
    expect(md).toContain("| high | TypeError: Cannot read property | `/api/auth/signin` | 150 | auth-security |")
    expect(md).toContain("**Generado:** 2026-12-27T00:00:00.000Z")
    expect(md).toContain("/fix-problems")
  })

  it("sin issues → mensaje de cero issues", () => {
    expect(formatReport([], { generatedAt: "x" })).toContain("Sin issues no resueltos")
  })

  it("escapa pipes del title para no romper la tabla", () => {
    const md = formatReport([issue({ title: "a | b" })], { generatedAt: "x" })
    expect(md).toContain("a \\| b")
    expect(md).not.toContain("| a | b |")
  })
})

describe("buildJsonReport", () => {
  it("estructura total + campos aplanados por issue", () => {
    const report = buildJsonReport([issue()], { generatedAt: "2026-12-27T00:00:00.000Z" })
    expect(report.total).toBe(1)
    expect(report.generatedAt).toBe("2026-12-27T00:00:00.000Z")
    expect(report.issues[0]).toEqual(
      expect.objectContaining({
        shortId: "SK-1",
        severity: "high",
        count: 150,
        route: "/api/auth/signin",
        suggestedProfile: "auth-security",
      }),
    )
    expect(typeof report.issues[0].count).toBe("number")
  })

  it("payload no-array → total 0", () => {
    expect(buildJsonReport(null).total).toBe(0)
  })
})

describe("parseArgs", () => {
  it("defaults: days=7, limit=20, sin out/json/help", () => {
    const args = parseArgs([])
    expect(args.days).toBe(7)
    expect(args.limit).toBe(20)
    expect(args.out).toBe(false)
    expect(args.json).toBe(false)
    expect(args.help).toBe(false)
  })

  it("parsea --days, --limit y --json", () => {
    const args = parseArgs(["--days", "14", "--limit", "5", "--json"])
    expect(args.days).toBe(14)
    expect(args.limit).toBe(5)
    expect(args.json).toBe(true)
  })

  it("--out sin valor → true (default production_artifacts/<hoy>)", () => {
    expect(parseArgs(["--out"]).out).toBe(true)
    expect(parseArgs(["--out", "--json"]).out).toBe(true)
  })

  it("--out con valor → directorio", () => {
    const args = parseArgs(["--out", "/tmp/triage"])
    expect(args.out).toBe("/tmp/triage")
  })

  it("--help / -h", () => {
    expect(parseArgs(["--help"]).help).toBe(true)
    expect(parseArgs(["-h"]).help).toBe(true)
  })
})

describe("missingEnv", () => {
  it("las tres vars completas → []", () => {
    expect(missingEnv({ SENTRY_AUTH_TOKEN: "t", SENTRY_ORG: "o", SENTRY_PROJECT: "p" })).toEqual([])
  })

  it("faltantes se listan en orden", () => {
    expect(missingEnv({})).toEqual(["SENTRY_AUTH_TOKEN", "SENTRY_ORG", "SENTRY_PROJECT"])
    expect(missingEnv({ SENTRY_ORG: "o" })).toEqual(["SENTRY_AUTH_TOKEN", "SENTRY_PROJECT"])
  })
})

describe("fetchSentryIssues (fetch inyectado, sin red)", () => {
  function fakeFetch(ok: boolean, status: number, body: unknown) {
    const calls: Array<{ url: string; init: Record<string, unknown> }> = []
    const fetchImpl = async (url: string, init: Record<string, unknown>) => {
      calls.push({ url, init })
      return { ok, status, statusText: status === 200 ? "OK" : "Error", json: async () => body }
    }
    return { fetchImpl, calls }
  }

  it("consulta el endpoint del proyecto con Bearer y parsea la lista", async () => {
    const data = [issue()]
    const { fetchImpl, calls } = fakeFetch(true, 200, data)
    const result = await fetchSentryIssues({
      org: "my-org",
      project: "my-project",
      token: "tok",
      days: 7,
      limit: 10,
      fetchImpl,
    })
    expect(result).toEqual(data)
    expect(calls[0].url).toContain("/api/0/projects/my-org/my-project/issues/")
    expect(calls[0].url).toContain("is:unresolved")
    expect(calls[0].url).toContain("statsPeriod=7d")
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe("Bearer tok")
  })

  it("respuesta no OK → lanza con el status", async () => {
    const { fetchImpl } = fakeFetch(false, 401, {})
    await expect(
      fetchSentryIssues({ org: "o", project: "p", token: "bad", days: 7, limit: 10, fetchImpl }),
    ).rejects.toThrow("Sentry API 401")
  })

  it("cuerpo no-array → []", async () => {
    const { fetchImpl } = fakeFetch(true, 200, { detail: "x" })
    await expect(
      fetchSentryIssues({ org: "o", project: "p", token: "t", days: 7, limit: 10, fetchImpl }),
    ).resolves.toEqual([])
  })
})

describe("CLI (exit codes, sin red)", () => {
  it("--help sale con exit 0 y muestra Usage", () => {
    const res = spawnSync(process.execPath, [SCRIPT, "--help"], {
      encoding: "utf-8",
      env: envWithoutSentry(),
    })
    expect(res.status).toBe(0)
    expect(res.stdout).toContain("Usage: node scripts/sentry-triage.js")
  })

  it("sin env vars → exit 1 con mensaje claro que nombra lo que falta", () => {
    const res = spawnSync(process.execPath, [SCRIPT], { encoding: "utf-8", env: envWithoutSentry() })
    expect(res.status).toBe(1)
    expect(res.stderr).toContain("SENTRY_AUTH_TOKEN")
    expect(res.stderr).toContain("SENTRY_ORG")
    expect(res.stderr).toContain("SENTRY_PROJECT")
    expect(res.stderr).toContain(".env.example")
  })

  it("--days inválido → exit 1 antes de tocar la API", () => {
    const res = spawnSync(process.execPath, [SCRIPT, "--days", "abc"], {
      encoding: "utf-8",
      env: { ...envWithoutSentry(), SENTRY_AUTH_TOKEN: "t", SENTRY_ORG: "o", SENTRY_PROJECT: "p" },
    })
    expect(res.status).toBe(1)
    expect(res.stderr).toContain("inválidos")
    expect(res.stderr).not.toContain("TypeError") // nunca llegó al fetch
  })
})
