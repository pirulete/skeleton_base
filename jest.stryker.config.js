/**
 * Jest config para Stryker — hereda la config raíz (ts-jest, moduleNameMapper,
 * jest-resolver/jest-node-transform de @react-pdf ESM, setup) y solo apaga
 * coverage (stryker gestiona los mutantes) con testTimeout generoso.
 * Las rutas <rootDir> sobreviven al sandbox de Stryker.
 */
/* eslint-disable @typescript-eslint/no-require-imports -- config CJS para Stryker */
const base = require("./jest.config.js");

/** @type {import('jest').Config} */
const config = {
  ...base,
  collectCoverage: false,
  coverageThreshold: undefined,
  testTimeout: 60_000,
  verbose: false,
};

module.exports = config;
