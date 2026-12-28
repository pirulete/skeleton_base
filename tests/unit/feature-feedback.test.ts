/**
 * Tests de scripts/feature-feedback.js (port del loop de negocio de StreetMove).
 *
 * Parser de FEATURES.md probado con un fixture en memoria que replica el
 * formato actual del skeleton (`## ✨ Título — YYYY-MM-DD` + bloquequote con
 * `> status:` / `> date:` / `> change_id:` / `> module:`), más el formato
 * viejo con fecha entre paréntesis. Sin tocar el FEATURES.md real del repo.
 */
import * as fs from "fs"
import * as os from "os"
import * as path from "path"
import { spawnSync } from "child_process"
import {
  daysSince,
  metaValue,
  hasFeedbackSection,
  parseHeader,
  parseFeatures,
  findFeaturesPendingFeedback,
  buildReport,
  parseArgs,
} from "../../scripts/feature-feedback"

const SCRIPT = path.resolve(__dirname, "..", "..", "scripts", "feature-feedback.js")
const REF_DATE = "2026-12-27"

const FIXTURE = `# FEATURES — Registro de Cambios

## ✨ Feature reciente sin feedback — 2026-12-20

> status: released
> release: v0.2
> date: 2026-12-20
> change_id: 2026-12-20-feature-reciente
> module: dashboard

### Problema

Algo pendiente de feedback.

## ✨ Feature con feedback ya registrado — 2026-12-21

> status: released
> date: 2026-12-21
> change_id: 2026-12-21-con-feedback
> module: admin

### Feedback

> **Fecha:** 2026-12-25
> **Estado:** usada
> **Decisión:** mantener

## ✨ Feature vieja fuera de ventana — 2026-10-01

> status: released
> date: 2026-10-01
> change_id: 2026-10-01-vieja
> module: infra

## ✨ Propuesta todavía no lanzada — 2026-12-22

> status: proposed
> date: 2026-12-22
> change_id: 2026-12-22-propuesta
> module: api

## ✨ Formato paréntesis sin date (2026-12-19)

> status: released
> change_id: 2026-12-19-parentesis
> module: db

## ✨ Mención de feedback en prosa — 2026-12-18

> status: released
> date: 2026-12-18
> change_id: 2026-12-18-prosa
> module: marketing

- **Admin UI**: listados con Sonner. Feedback con Sonner (esto NO es sección de feedback).

## ✨ Fecha metadata distinta del header — 2026-12-01

> status: released
> date: 2026-12-25
> change_id: 2026-12-25-fecha-meta
> module: auth

## ✨ Con bloque de código dentro — 2026-12-17

> status: released
> date: 2026-12-17
> change_id: 2026-12-17-con-codigo
> module: infra

\`\`\`markdown
## ✨ Entrada falsa dentro del fence (2026-12-01)
> status: released
> date: 2026-12-01
### Feedback
\`\`\`

## ✨ Pendiente con línea Feedback: — 2026-12-16

> status: released
> date: 2026-12-16
> change_id: 2026-12-16-linea-feedback

Feedback: usada, decidido mantener.
`

describe("daysSince", () => {
  it("computa días entre fechas YYYY-MM-DD", () => {
    expect(daysSince("2026-12-20", "2026-12-27")).toBe(7)
    expect(daysSince("2026-12-27", "2026-12-27")).toBe(0)
  })

  it("fecha inválida o ausente → null", () => {
    expect(daysSince(null as unknown as string, REF_DATE)).toBeNull()
    expect(daysSince("no-es-fecha", REF_DATE)).toBeNull()
    expect(daysSince("2026-12-20", "tampoco")).toBeNull()
  })
})

describe("metaValue", () => {
  it("lee el formato del skeleton (clave en minúsculas)", () => {
    const lines = ["> status: released", "> change_id: chg-1", "> module: dashboard"]
    expect(metaValue(lines, ["status"])).toBe("released")
    expect(metaValue(lines, ["change_id"])).toBe("chg-1")
    expect(metaValue(lines, ["module"])).toBe("dashboard")
  })

  it("lee el formato StreetMove (negrita, Change ID con backticks)", () => {
    const lines = ["> **Status:** released | **Release:** v8.4", "> **Change ID:** `chg-2`"]
    expect(metaValue(lines, ["status"])).toBe("released | **Release:** v8.4")
    expect(metaValue(lines, ["change_id"])).toBe("chg-2")
  })

  it("clave ausente → null", () => {
    expect(metaValue(["> module: api"], ["status"])).toBeNull()
  })
})

describe("hasFeedbackSection", () => {
  it("detecta encabezado ### Feedback y línea Feedback:", () => {
    expect(hasFeedbackSection(["", "### Feedback", "", "> **Estado:** usada"])).toBe(true)
    expect(hasFeedbackSection(["Feedback: usada"])).toBe(true)
    expect(hasFeedbackSection(["> **Feedback:** usada"])).toBe(true)
  })

  it("una mención en prosa NO cuenta como feedback", () => {
    expect(hasFeedbackSection(["- **Admin UI**: Feedback con Sonner."])).toBe(false)
    expect(hasFeedbackSection(["Sin menciones de nada."])).toBe(false)
  })
})

describe("parseHeader", () => {
  it("formato 'Título — YYYY-MM-DD'", () => {
    const { title, date } = parseHeader("## ✨ Fase 2 (cross-repo) — UX/UI rápida — 2026-12-26")
    expect(title).toBe("Fase 2 (cross-repo) — UX/UI rápida")
    expect(date).toBe("2026-12-26")
  })

  it("formato viejo 'Título (YYYY-MM-DD)'", () => {
    const { title, date } = parseHeader("## ✨ Harness refactor: módulos (2026-09-16)")
    expect(title).toBe("Harness refactor: módulos")
    expect(date).toBe("2026-09-16")
  })

  it("header sin fecha → date null", () => {
    const { title, date } = parseHeader("## Algo sin fecha")
    expect(title).toBe("Algo sin fecha")
    expect(date).toBeNull()
  })
})

describe("parseFeatures", () => {
  const features = parseFeatures(FIXTURE)

  it("extrae todas las entries del fixture (ignora el fence)", () => {
    // 9 entries reales; la falsa dentro del ``` no cuenta
    expect(features).toHaveLength(9)
    expect(features.map((f) => f.title)).not.toContain("Entrada falsa dentro del fence")
  })

  it("lee metadata status/change_id/module", () => {
    const f = features.find((x) => x.title.startsWith("Feature reciente"))
    expect(f).toMatchObject({
      status: "released",
      changeId: "2026-12-20-feature-reciente",
      module: "dashboard",
      date: "2026-12-20",
      hasFeedback: false,
    })
  })

  it("la fecha del metadata pisa a la del header", () => {
    const f = features.find((x) => x.title.startsWith("Fecha metadata distinta"))
    expect(f?.date).toBe("2026-12-25")
  })

  it("detecta feedback por ### y por línea Feedback:, pero no en prosa", () => {
    expect(features.find((x) => x.title.includes("con feedback ya"))?.hasFeedback).toBe(true)
    expect(features.find((x) => x.title.includes("línea Feedback"))?.hasFeedback).toBe(true)
    expect(features.find((x) => x.title.includes("prosa"))?.hasFeedback).toBe(false)
  })

  it("formato paréntesis toma la fecha del header", () => {
    const f = features.find((x) => x.title.includes("paréntesis"))
    expect(f?.date).toBe("2026-12-19")
    expect(f?.changeId).toBe("2026-12-19-parentesis")
  })

  it("status no released se preserva (lo filtra findFeaturesPendingFeedback)", () => {
    expect(features.find((x) => x.title.includes("Propuesta"))?.status).toBe("proposed")
  })
})

describe("findFeaturesPendingFeedback", () => {
  it("solo released, sin feedback y dentro de --days (default 30, refDate 2026-12-27)", () => {
    const pending = findFeaturesPendingFeedback(FIXTURE, { days: 30, refDate: REF_DATE })
    const titles = pending.map((f) => f.title)
    // En ventana y sin feedback
    expect(titles).toContain("Feature reciente sin feedback")
    expect(titles).toContain("Formato paréntesis sin date")
    expect(titles).toContain("Fecha metadata distinta del header") // fecha real 2026-12-25
    expect(titles).toContain("Con bloque de código dentro")
    // Excluidas
    expect(titles).not.toContain("Feature con feedback ya registrado")
    expect(titles).not.toContain("Feature vieja fuera de ventana") // 87 días
    expect(titles).not.toContain("Propuesta todavía no lanzada")
    expect(titles).not.toContain("Pendiente con línea Feedback:")
  })

  it("respeta --days: con ventana de 5 días la entry de 2026-12-20 sale", () => {
    const titles = findFeaturesPendingFeedback(FIXTURE, { days: 5, refDate: REF_DATE }).map((f) => f.title)
    expect(titles).not.toContain("Feature reciente sin feedback") // 7 días
    expect(titles).toContain("Fecha metadata distinta del header") // 2 días
  })

  it("con ventana enorme incluye también la vieja (pero sigue excluyendo feedback/proposed)", () => {
    const pending = findFeaturesPendingFeedback(FIXTURE, { days: 3650, refDate: REF_DATE })
    const titles = pending.map((f) => f.title)
    expect(titles).toContain("Feature vieja fuera de ventana")
    expect(titles).not.toContain("Propuesta todavía no lanzada")
    expect(titles).not.toContain("Feature con feedback ya registrado")
  })

  it("incluye ageDays, changeId y module en cada item", () => {
    const item = findFeaturesPendingFeedback(FIXTURE, { days: 30, refDate: REF_DATE }).find(
      (f) => f.title === "Feature reciente sin feedback",
    )
    expect(item).toEqual({
      title: "Feature reciente sin feedback",
      date: "2026-12-20",
      ageDays: 7,
      changeId: "2026-12-20-feature-reciente",
      module: "dashboard",
      status: "released",
    })
  })

  it("content vacío → []", () => {
    expect(findFeaturesPendingFeedback("", { days: 30, refDate: REF_DATE })).toEqual([])
  })
})

describe("buildReport", () => {
  it("sin pendientes → mensaje de cero", () => {
    expect(buildReport([], { days: 30 })).toContain("No hay features pendientes")
  })

  it("tabla con feature, fecha, días y change id + plantilla de feedback", () => {
    const pending = findFeaturesPendingFeedback(FIXTURE, { days: 30, refDate: REF_DATE })
    const report = buildReport(pending, { days: 30 })
    expect(report).toContain("| Feature reciente sin feedback | 2026-12-20 | 7 | dashboard | 2026-12-20-feature-reciente |")
    expect(report).toContain("### Feedback")
    expect(report).toContain("usada | parcial | no usada")
    expect(report).toContain("últimos 30 días")
  })
})

describe("parseArgs", () => {
  it("defaults: days=30, sin json/help", () => {
    const args = parseArgs([])
    expect(args.days).toBe(30)
    expect(args.json).toBe(false)
    expect(args.help).toBe(false)
  })

  it("parsea --days, --json y --help", () => {
    expect(parseArgs(["--days", "7"]).days).toBe(7)
    expect(parseArgs(["--json"]).json).toBe(true)
    expect(parseArgs(["--help"]).help).toBe(true)
    expect(parseArgs(["-h"]).help).toBe(true)
  })
})

describe("CLI (con FEATURES.md temporal en cwd)", () => {
  const tmpDirs: string[] = []

  function makeCwd(withFeatures: boolean): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "feature-feedback-test-"))
    tmpDirs.push(dir)
    if (withFeatures) fs.writeFileSync(path.join(dir, "FEATURES.md"), FIXTURE, "utf-8")
    return dir
  }

  afterAll(() => {
    for (const dir of tmpDirs) fs.rmSync(dir, { recursive: true, force: true })
  })

  it("--help sale con exit 0 y muestra Usage", () => {
    const res = spawnSync(process.execPath, [SCRIPT, "--help"], {
      encoding: "utf-8",
      cwd: makeCwd(true),
    })
    expect(res.status).toBe(0)
    expect(res.stdout).toContain("Usage: node scripts/feature-feedback.js")
  })

  it("--json imprime JSON parseable con los pendientes del fixture", () => {
    const res = spawnSync(process.execPath, [SCRIPT, "--days", "30", "--json"], {
      encoding: "utf-8",
      cwd: makeCwd(true),
      env: { ...process.env, TZ: "UTC" },
    })
    expect(res.status).toBe(0)
    const data = JSON.parse(res.stdout)
    expect(data.days).toBe(30)
    expect(data.total).toBe(data.pending.length)
    expect(data.total).toBeGreaterThan(0)
    expect(data.pending.some((f: { title: string }) => f.title.includes("reciente"))).toBe(true)
    expect(data.pending.some((f: { title: string }) => f.title.includes("vieja"))).toBe(false)
  })

  it("sin FEATURES.md → exit 1 con mensaje claro", () => {
    const res = spawnSync(process.execPath, [SCRIPT], {
      encoding: "utf-8",
      cwd: makeCwd(false),
    })
    expect(res.status).toBe(1)
    expect(res.stderr).toContain("No se pudo leer")
    expect(res.stderr).toContain("FEATURES.md")
  })

  it("--days inválido → exit 1", () => {
    const res = spawnSync(process.execPath, [SCRIPT, "--days", "abc"], {
      encoding: "utf-8",
      cwd: makeCwd(true),
    })
    expect(res.status).toBe(1)
    expect(res.stderr).toContain("inválido")
  })
})
