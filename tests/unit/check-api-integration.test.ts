/**
 * Prueba lib/modules/harness/api-integration.js (lógica del gate api_integration)
 * y el wrapper CLI scripts/check-api-integration.js.
 *
 * Contrato verificado:
 * - descubrimiento recursivo de *.spec.ts bajo rootDir (tolera dir ausente/vacío)
 * - guard = aserciones status()).toBe(401|403); 400/404/429 NO cuentan
 * - ratio estricto > 0.8 (80% exacto pasa); archivos sin test( ignorados
 * - exención por convención: basename con /guard/i queda fuera del ratio
 */
import * as fs from "fs"
import * as os from "os"
import * as path from "path"
import { spawnSync } from "child_process"

// eslint-disable-next-line @typescript-eslint/no-require-imports -- test CJS
const { scanApiTests, classifyFile, findGuardOnlyFiles } = require("../../lib/modules/harness/api-integration.js") as {
  scanApiTests: (rootDir: string) => string[]
  classifyFile: (content: string) => { guardTests: number; totalTests: number; ratio: number; isGuardHeavy: boolean }
  findGuardOnlyFiles: (rootDir: string) => Array<{ file: string; guardTests: number; totalTests: number; ratio: string }>
}

const SCRIPT = path.resolve(__dirname, "..", "..", "scripts", "check-api-integration.js")
const tmpDirs: string[] = []

function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "api-integration-test-"))
  tmpDirs.push(dir)
  return dir
}

/** Crea un fixture con los archivos indicados (ruta relativa → contenido). */
function makeFixture(files: Record<string, string>): string {
  const root = makeTmpDir()
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel)
    fs.mkdirSync(path.dirname(full), { recursive: true })
    fs.writeFileSync(full, content, "utf-8")
  }
  return root
}

function guardOnly(n: number): string {
  return Array.from({ length: n }, (_, i) => `test("guard ${i}", async ({ request }) => {
  const res = await request.get("/x");
  expect(res.status()).toBe(401);
});`).join("\n")
}

function happy(n: number): string {
  return Array.from({ length: n }, (_, i) => `test("happy ${i}", async () => {
  const res = await ctx.get("/x");
  expect(res.status()).toBe(200);
});`).join("\n")
}

afterAll(() => {
  for (const dir of tmpDirs) fs.rmSync(dir, { recursive: true, force: true })
})

describe("scanApiTests", () => {
  it("descubre recursivamente specs en subdirs anidados y ordena", () => {
    const root = makeFixture({
      "admin/notifications/settings-happy.spec.ts": happy(1),
      "auth/signin-guard.spec.ts": guardOnly(2),
      "public/contact-rate-limit.spec.ts": happy(1),
      "deep/nested/dir/other.spec.ts": happy(1),
      "admin/marketing/helpers.ts": "export const x = 1",
      "not-a-spec.ts": "test(",
    })
    expect(scanApiTests(root)).toEqual([
      "admin/notifications/settings-happy.spec.ts",
      "auth/signin-guard.spec.ts",
      "deep/nested/dir/other.spec.ts",
      "public/contact-rate-limit.spec.ts",
    ])
  })

  it("dir ausente retorna []", () => {
    expect(scanApiTests(path.join(makeTmpDir(), "noexiste"))).toEqual([])
  })

  it("dir vacío retorna []", () => {
    expect(scanApiTests(makeTmpDir())).toEqual([])
  })
})

describe("classifyFile", () => {
  it("cuenta solo aserciones 401/403 como guards (no 400/404/429)", () => {
    const content = `
      expect(res.status()).toBe(401);
      expect(res.status()).toBe(403);
      expect(res.status()).toBe(400);
      expect(res.status()).toBe(404);
      expect(res.status()).toBe(429);
      expect(res.status()).toBe(200);
      test("a", fn);
      test("b", fn);
    `
    const result = classifyFile(content)
    expect(result.guardTests).toBe(2)
    expect(result.totalTests).toBe(2)
    expect(result.ratio).toBe(1)
    expect(result.isGuardHeavy).toBe(true)
  })

  it("ratio exacto 0.8 NO es guard-heavy (umbral estricto >)", () => {
    const result = classifyFile(guardOnly(4) + "\n" + happy(1))
    expect(result.guardTests).toBe(4)
    expect(result.totalTests).toBe(5)
    expect(result.ratio).toBeCloseTo(0.8)
    expect(result.isGuardHeavy).toBe(false)
  })

  it("ratio > 0.8 es guard-heavy", () => {
    const result = classifyFile(guardOnly(5) + "\n" + happy(1))
    expect(result.guardTests).toBe(5)
    expect(result.totalTests).toBe(6)
    expect(result.isGuardHeavy).toBe(true)
  })

  it("archivo sin test( no es guard-heavy (totalTests 0)", () => {
    const result = classifyFile('import { test } from "@playwright/test";')
    expect(result.totalTests).toBe(0)
    expect(result.isGuardHeavy).toBe(false)
  })
})

describe("findGuardOnlyFiles", () => {
  it("exime por convención los basenames que matchea /guard/i", () => {
    const root = makeFixture({
      "auth/signin-guard.spec.ts": guardOnly(3),
      "admin/marketing/guard.spec.ts": guardOnly(2),
    })
    expect(findGuardOnlyFiles(root)).toEqual([])
  })

  it("flagga archivos mixtos >80% con ruta relativa", () => {
    const root = makeFixture({
      "admin/notifications/settings.spec.ts": guardOnly(5) + "\n" + happy(1),
      "user/ok.spec.ts": happy(3),
    })
    const warnings = findGuardOnlyFiles(root)
    expect(warnings).toHaveLength(1)
    expect(warnings[0].file).toBe("admin/notifications/settings.spec.ts")
    expect(warnings[0].guardTests).toBe(5)
    expect(warnings[0].totalTests).toBe(6)
    expect(warnings[0].ratio).toBe("83%")
  })

  it("user/notifications.spec.ts (5/7 = 71%) no genera warning", () => {
    const root = makeFixture({
      "user/notifications.spec.ts": guardOnly(5) + "\n" + happy(2),
    })
    expect(findGuardOnlyFiles(root)).toEqual([])
  })
})

describe("CLI scripts/check-api-integration.js", () => {
  function runCli(root: string) {
    return spawnSync(process.execPath, [SCRIPT], {
      encoding: "utf-8",
      env: { ...process.env, API_TESTS_ROOT: root },
    })
  }

  it("árbol sin warnings → exit 0", () => {
    const root = makeFixture({
      "a/happy.spec.ts": happy(2),
      "a/guard.spec.ts": guardOnly(2),
    })
    const res = runCli(root)
    expect(res.status).toBe(0)
    expect(res.stdout).toContain("✅")
  })

  it("archivo guard-heavy → exit 1 con ruta relativa en la salida", () => {
    const root = makeFixture({
      "admin/notifications/settings.spec.ts": guardOnly(3),
    })
    const res = runCli(root)
    expect(res.status).toBe(1)
    expect(res.stdout).toContain("admin/notifications/settings.spec.ts")
    expect(res.stdout).toContain("(100%)")
  })

  it("dir ausente → exit 0", () => {
    const res = runCli(path.join(makeTmpDir(), "noexiste"))
    expect(res.status).toBe(0)
  })
})
