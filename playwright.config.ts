import { defineConfig } from "@playwright/test";

/**
 * `webServer` (F0.0 / F1): la suite API exige un servidor real en `:3000`
 * (`beforeAll` de los helpers hace signIn → `/api/auth/csrf`). Sin él, los
 * specs revientan con ECONNREFUSED antes del guard `serverUp()`.
 *
 * Se construye y arranca igual que `ci.yml` (build previo + `next start` +
 * polling a `/api/health`), pero autónomo: `npx next build` (mismo cmd que el
 * gate `build` del harness) en vez de `pnpm run build`, porque ese último corre
 * `db:migrate` y el gate de tests no debe migrar. Se buildea SIEMPRE (no
 * condicional a `.next`): un `.next` viejo serviría código desactualizado y
 * produciría falsos verdes.
 *
 * `reuseExistingServer: true` (paridad con `ci.yml`, que ya deja un server
 * arriba antes de Playwright): si ya hay algo escuchando en `:3000`, se reusa.
 * Riesgo asumido y documentado en problems-triage.md: un server viejo con
 * build viejo se reusa tal cual — para el harness local se arranca desde un
 * `:3000` libre.
 */
export default defineConfig({
  // Descubre specs de API (tests/api) y E2E (tests/e2e). Los unit (*.test.ts, Jest) quedan excluidos.
  testDir: "tests",
  testMatch: "**/*.spec.ts",
  // F2: 30 s no cubre los specs caros (pdf-happy ~78 s con workers por defecto).
  timeout: 90_000,
  retries: 1,
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000",
    headless: true,
  },
  webServer: {
    command: "npx next build && pnpm run start",
    url: "http://localhost:3000/api/health",
    reuseExistingServer: true,
    timeout: 240_000,
  },
  projects: [
    // API: paralela (workers por defecto) — suite larga, hermética por spec.
    { name: "api", testDir: "tests/api" },
    // E2E (F3): serial. `terms-acceptance` publica la versión vigente GLOBAL de
    // términos y `admin-*` chocan con el modal forzado si corren en paralelo.
    { name: "e2e", testDir: "tests/e2e", workers: 1 },
  ],
});
