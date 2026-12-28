/**
 * Harness Scope — FUENTE ÚNICA de `SHARED_DEPS` (dependencias compartidas
 * cuyo toque obliga a la SUITE COMPLETA en validaciones intermedias) (Fase 3.2).
 *
 * Extraído para que el clasificador de impacto (`impact.js`) — y cualquier
 * futuro emisor de comandos acotados — consuman la MISMA lista: un shared-dep
 * nuevo agregado en un solo sitio sería una puerta de escape silenciosa
 * (drift). Vive en `lib/modules/harness/` → `harness-manifest.json` ya lo
 * copia recursivo (entrada `"lib/modules/harness/"`), así que se propaga a
 * clonados sin tocar el manifest.
 */
"use strict";

/**
 * Prefijos/path exactos cuyo toque obliga a la SUITE COMPLETA (dependencias
 * compartidas). Evaluados en orden; el primero que matchea decide.
 */
const SHARED_DEPS = [
  { re: /^app\/layout\.tsx$/, reason: "root layout compartido por todas las rutas" },
  { re: /^app\/globals\.css$/, reason: "tokens globales de estilo" },
  { re: /^components\/layout\//, reason: "shell público compartido (header/footer en todas las rutas, incl. auth)" },
  { re: /^proxy\.ts$/, reason: "proxy i18n global" },
  { re: /^auth\.ts$/, reason: "config Auth.js" },
  { re: /^lib\/auth\//, reason: "guards/roles compartidos" },
  { re: /^lib\/db\/(schema|tenant-schema|index)\.ts$/, reason: "schema/conn de DB compartida" },
  { re: /^drizzle\//, reason: "migraciones" },
  { re: /^(jest|playwright|tsconfig|eslint)[.\w-]*\.(js|mjs|json|ts)$/, reason: "config de tooling/test" },
  { re: /^package\.json$/, reason: "dependencias/scripts" },
  { re: /^pnpm-lock\.yaml$/, reason: "lockfile" },
  { re: /^lib\/modules\/harness\//, reason: "gates del harness" },
  { re: /^lib\/policy\//, reason: "reglas de riesgo del harness" },
  // Tooling de validación del harness (antes caía en "sin regla" → full de
  // todas formas; ahora es clasificación declarativa).
  { re: /^scripts\/(validate-harness|db-latency)\.js$/, reason: "tooling de validación del harness" },
];

/**
 * Devuelve el motivo de escalamiento a suite completa, o null si puede acotarse.
 * @param {string} file path repo-relative (los callers pasan paths git ya
 * normalizados con `/`)
 * @returns {string|null}
 */
function isSharedDep(file) {
  const rule = SHARED_DEPS.find((r) => r.re.test(file));
  return rule ? rule.reason : null;
}

module.exports = { SHARED_DEPS, isSharedDep };
