/* eslint-disable @typescript-eslint/no-require-imports -- módulo CJS intencional */
/**
 * Change-map parser — extrae los paths "owned" de un `change-map.md`
 * (Fase 4: alimenta `--impact <change_id>` en `validate.js`).
 *
 * Fuente de ownership: los tokens entre backticks que parezcan archivos del
 * repo (extensión conocida o, sin ella, con `/` y segmentos `[\w.-]`), con
 * expansión de llaves `{a,b}`. Los bloques fenced se ignoran (tienen corridas
 * impares de backticks que desfasan el pairing inline — bug real visto en
 * educ-ate) y la prosa (`pnpm run lint`) queda fuera por diseño.
 *
 * Puerto del parser de `scripts/release-ownership.js` de educ-ate, extraído
 * como módulo puro (fs solo en `latestChangeId`) para que el harness lo
 * consuma sin arrastrar el CLI de ownership completo.
 *
 * CJS para compatibilidad con Jest y harness. Vive en
 * `lib/modules/harness/` → el manifest ya lo copia recursivo a clonados.
 */
"use strict";

const fs = require("fs");
const path = require("path");

const PROJECT_ROOT = path.resolve(__dirname, "..", "..", "..");
const ARTIFACTS_DIR = path.join(PROJECT_ROOT, "production_artifacts");

/** Extensiones que identifican un path como archivo del repo. */
const KNOWN_EXT = new Set([
  "ts", "tsx", "js", "jsx", "json", "css", "sql", "md", "env", "txt",
  "mjs", "mts", "cjs", "toml", "yaml", "yml", "example",
  "patch", // parches de pnpm (pnpm.patchedDependencies)
  "pdf", "xlsx", // fixtures de test
  "gitignore", // `.gitignore` evalúa la extensión final "gitignore"
]);

/**
 * Expande `prefijo{a,b}sufijo` en variantes (mismo alcance que features_check:
 * sin anidación, que no existe en los change-map).
 */
function expandBraces(ref) {
  const open = ref.indexOf("{");
  if (open === -1) return [ref];
  const close = ref.indexOf("}", open);
  if (close === -1) return [ref];
  const options = ref.slice(open + 1, close).split(",");
  if (options.length < 2) return [ref];
  const prefix = ref.slice(0, open);
  const suffix = ref.slice(close + 1);
  return options.flatMap((opt) => expandBraces(prefix + opt + suffix));
}

/** ¿El token entre backticks parece un path de archivo del repo? */
function isFilePathRef(ref) {
  if (ref.length > 120 || ref.includes("\n") || ref.includes("*")) return false;
  if (ref.startsWith("..") || ref.includes("node_modules") || ref.startsWith("/")) return false;
  const extMatch = ref.match(/\.(\w+)$/);
  if (extMatch) return KNOWN_EXT.has(extMatch[1].toLowerCase());
  // Sin extensión (p. ej. `.husky/pre-commit`): exige `/` + segmentos
  // `[\w.-]` ⇒ prosa y directorios con barra final quedan rechazados.
  if (!ref.includes("/")) return false;
  return ref.split("/").every((seg) => seg.length > 0 && /^[\w.-]+$/.test(seg));
}

/**
 * Extrae los paths owned de un change-map.md.
 * @param {string} markdown contenido del change-map
 * @returns {string[]} paths owned (sin duplicados, orden estable)
 */
function parseOwnedFiles(markdown) {
  // Strip de bloques fenced: sus backticks impares desfasan el pairing inline
  // y el parseo devolvería 0 paths (bug real de educ-ate).
  const text = String(markdown || "").replace(/```[\s\S]*?```/g, "");
  const out = new Set();
  const regex = /`([^`]+)`/g;
  let match;
  while ((match = regex.exec(text)) !== null) {
    const ref = match[1].trim();
    if (!isFilePathRef(ref)) continue;
    for (const expanded of expandBraces(ref)) out.add(expanded);
  }
  return [...out];
}

/** Último change dir fechado (YYYY-MM-DD-*) por orden lexicográfico. */
function latestChangeId() {
  if (!fs.existsSync(ARTIFACTS_DIR)) return null;
  const dated = fs
    .readdirSync(ARTIFACTS_DIR)
    .filter((f) => /^\d{4}-\d{2}-\d{2}-/.test(f))
    .filter((f) => fs.statSync(path.join(ARTIFACTS_DIR, f)).isDirectory())
    .sort();
  return dated[dated.length - 1] ?? null;
}

module.exports = { KNOWN_EXT, expandBraces, isFilePathRef, parseOwnedFiles, latestChangeId };
