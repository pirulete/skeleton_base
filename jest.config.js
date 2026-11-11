/** @type {import('jest').Config} */
const config = {
  testEnvironment: 'node',
  // FL5 (fix-fl5-timeouts-2026-11-11): UN solo punto de verdad para timeouts.
  // Suites SQL reales: ~16 s aisladas, hasta ~71 s en corrida completa (131
  // suites) → con 20 s el gate `unit` era intermitente (timeout en hooks).
  // Cero jest.setTimeout por suite (los 60/60/120 pisaban este valor); el test
  // FL5 de harness-checks lo bloquea. En CI skipean sin DATABASE_URL.
  // Segundo modo (b) DEADLOCK 40P01: suites SQL concurrentes sobre la misma
  // branch Neon (10 suites ≈ 250 s en serie por latencia de red). Probado:
  // --maxWorkers=4 NO lo resuelve → `test:unit` corre con --runInBand
  // (package.json): 131/131 estable a cambio de ~299 s vs ~90 s en paralelo.
  testTimeout: 120000,
  roots: ['<rootDir>/tests/unit'],
  testMatch: ['**/*.test.ts', '**/*.test.tsx', '**/*.spec.ts', '**/*.test.js'],
  transform: {
    '^.+\\.tsx?$': ['ts-jest', {
      useESM: false,
      tsconfig: 'tsconfig.json',
      jsx: 'react-jsx',
    }],
    // R2: @react-pdf/renderer es ESM-only ("type":"module") y jest corre en
    // CJS → sus .js (y los de su árbol) se re-escriben a CommonJS con el SWC
    // de Next (scripts/jest-node-transform.js). Solo rutas de node_modules;
    // el código del repo sigue en ts-jest.
    '^.*node_modules/.+\\.jsx?$': '<rootDir>/scripts/jest-node-transform.js',
  },
  // Sin ignore: los .js ESM de node_modules necesitan el transformer de arriba.
  // NO se acota a @react-pdf/*: el árbol trae deps ESM-only fuera del scope
  // (p.ej. color-string@2) y con pnpm el path vive bajo `.pnpm/` — un
  // negative lookahead fino los deja sin transformar y rompe pdf-smoke.
  transformIgnorePatterns: [],
  // R2: resolver con reintento bajo la condición `import` SOLO para requests
  // `@react-pdf/*` — hay subpaths ESM-only (p.ej. `@react-pdf/hyphenate/en-us`,
  // exports sin condición `require`) que jest CJS no resuelve. Los demás
  // paquetes resuelven igual que antes (sin tocar sus condiciones).
  resolver: '<rootDir>/scripts/jest-resolver.js',
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/$1',
  },
  setupFilesAfterEnv: ['<rootDir>/tests/unit/setup.ts'],
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'json', 'node'],
  testPathIgnorePatterns: ['/node_modules/', '/tests/e2e/', '/tests/api/', '/tests/fixtures/', '/tests/helpers/'],
  verbose: true,
  collectCoverage: true,
  collectCoverageFrom: [
    'lib/**/*.ts',
    '!lib/db/migrations/**',
    '!**/node_modules/**',
  ],
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov', 'html'],
  coverageThreshold: {
    global: {
      branches: 30,
      functions: 40,
      lines: 50,
      statements: 50,
    },
  },
}

module.exports = config
