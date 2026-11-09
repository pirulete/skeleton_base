/**
 * Stryker Mutation Testing Configuration — skeleton_base
 * Stryker v10 + Node v22 + Jest 30 (mismo setup que StreetMove, portado T1→B).
 *
 * Scope: 6 archivos de LÓGICA PURA de alto riesgo (RBAC, auth, riesgo,
 * matemática de negocio, SEO) — cero imports de DB/renderer.
 * coverageAnalysis: "off" — corre TODOS los tests por mutante (más fiable).
 * Con este scope el run completo toma ~30-60 min.
 *
 * Uso:
 *   pnpm run test:mutation                  # manual (npx stryker run stryker.conf.mjs)
 *   node scripts/validate-harness.js --mutation
 *   (auto: el gate se añade solo cuando risk_policy = HIGH)
 *   Stryker v10: el config es argumento posicional — NO existe --config.
 *
 * Gate: "mutation" en lib/modules/harness/gates.js — severity WARNING.
 */

/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
const config = {
  packageManager: "pnpm",
  plugins: ["@stryker-mutator/jest-runner"],
  reporters: ["clear-text", "html"],
  testRunner: "jest",
  jest: {
    configFile: "jest.stryker.config.js",
  },
  // Lógica pura de alto riesgo (sin DB, sin renderer, sin I/O)
  mutate: [
    "lib/auth/role-utils.ts",        // matriz rol→capacidad (RBAC)
    "lib/auth/password.ts",          // validación de passwords
    "lib/auth/post-login.ts",        // decisión post-login (postLoginPath)
    "lib/policy/risk-rules.js",      // reglas de riesgo del harness
    "lib/rubric/score.ts",           // motor de puntuación de rúbricas
    "lib/marketing/sitemap-builder.ts", // builder SEO puro
  ],
  thresholds: {
    high: 80,
    low: 60,
  },
  timeoutMS: 60_000,
  concurrency: 2,
  coverageAnalysis: "off",
};

export default config;
