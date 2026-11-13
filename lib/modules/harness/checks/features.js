/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Harness Check: FEATURES.md file references.
 * CJS para compatibilidad con Jest y harness.
 */
"use strict";

const fs = require("fs");
const path = require("path");

/** Directorios que jamás entran al índice de resolución (coste + ruido). */
const INDEX_SKIP = new Set([
  "node_modules", ".next", ".git", "coverage", ".validation",
  "production_artifacts", "test-results", "info", ".stryker-tmp", "drizzle",
]);

/**
 * Expande `prefijo{a,b}sufijo` en todas las variantes (varios grupos
 * secuenciales sí; anidación `{a,{b,c}}` no — no existe en FEATURES.md).
 * `lib/db/queries/{user-tenants,tenant-queries}.ts` → 2 refs reales.
 * Sin `{` → devuelve `[ref]` (camino habitual, cero coste).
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

/**
 * Índice perezoso de rutas relativas del repo (una sola caminata, solo si
 * hace falta). Se llena la primera vez que una referencia no resuelve desde
 * la raíz — el caso `checks/artifacts.js`, que en FEATURES.md se escribe
 * relativo al directorio que lo contiene y no a la raíz del repo (FL3).
 */
function createFileIndex(projectRoot) {
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!INDEX_SKIP.has(entry.name)) walk(path.join(dir, entry.name));
      } else {
        files.push(path.relative(projectRoot, path.join(dir, entry.name)).split(path.sep).join("/"));
      }
    }
  };
  walk(projectRoot);
  return files;
}

/**
 * ¿Existe la referencia? (1) ruta literal desde la raíz, o (2) como sufijo de
 * una ruta real del repo. El sufijo acepta referencias relativas sin volver
 * laxo el gate: un ref realmente roto (`lib/foo/no-existe.ts`) no tiene sufijo
 * que lo salve.
 */
function referenceExists(projectRoot, ref, index) {
  if (fs.existsSync(path.join(projectRoot, ref))) return true;
  const needle = `/${ref}`;
  return index.some((file) => file === ref || file.endsWith(needle));
}

function isKnownFileRef(ref) {
  if (ref.startsWith("http")) return false;
  if (/^(POST|GET|PUT|DELETE|HEAD|PATCH)\s/.test(ref)) return false;
  if (/^@[\w-]+\/[\w-]+/.test(ref)) return false;
  if (ref.startsWith("/")) return false;
  if (ref.includes("node_modules")) return false;
  if (/^pnpm |^npm |^npx |^yarn |^node /.test(ref)) return false;
  if (/\n/.test(ref)) return false;
  if (ref.length > 120) return false;
  if (/=>/.test(ref)) return false;
  if (/^(import |export |const |let |var |function |return )/.test(ref)) return false;
  if (/@/.test(ref)) return false;
  if (ref.startsWith('.')) return false;
  if (/^[a-z]+\.[a-z]+$/.test(ref)) return false;
  if (/<.*>/.test(ref)) return false;
  if (ref.includes("*")) return false;
  if (ref.includes("YYYY-MM-DD")) return false;

  const extMatch = ref.match(/\.(\w+)$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : '';
  const knownExts = ['ts', 'tsx', 'js', 'jsx', 'json', 'css', 'sql', 'md', 'env', 'txt', 'mjs', 'mts', 'toml', 'yaml', 'yml'];
  const hasKnownExt = knownExts.includes(ext);

  if (!hasKnownExt) return false;

  if (ref.includes('/')) return true;
  if (ref.startsWith('_')) return true;
  return false;
}

/**
 * Devuelve solo la ENTRADA MÁS RECIENTE de FEATURES.md (el primer bloque
 * `## ` hasta el siguiente). Se listan de más reciente a más viejo, así que
 * la primera es la del cambio activo.
 *
 * H7 (fix-features-entrada-actual-2026-11-13): antes se evaluaba TODO el
 * archivo, y las entradas históricas siguen referenciando archivos que un
 * cambio posterior eliminó (p.ej. `admin-nav.tsx` absorbido en la
 * homologación visual) → "missing" permanente que crecía con cada
 * eliminación. Una entrada documenta lo que existía en SU momento: solo la
 * actual representa el estado del repo.
 */
function latestEntryLines(content) {
  const lines = content.split("\n");
  const start = lines.findIndex((line) => line.startsWith("## "));
  if (start === -1) return lines; // sin entradas marcadas: evalúa todo (comportamiento previo)
  const end = lines.findIndex((line, i) => i > start && line.startsWith("## "));
  return lines.slice(start, end === -1 ? undefined : end);
}

function checkFeaturesFiles(projectRoot) {
  process.stdout.write(`  ⏳ FEATURES.md file references... `);
  const featuresPath = path.join(projectRoot, "FEATURES.md");
  if (!fs.existsSync(featuresPath)) {
    process.stdout.write("❌ (FEATURES.md not found)\n");
    return { passed: false, output: "FEATURES.md not found" };
  }

  const content = fs.readFileSync(featuresPath, "utf-8");
  const lines = latestEntryLines(content);
  const fileRefs = [];

  for (const line of lines) {
    const regex = /`([^`]+)`/g;
    let match;
    while ((match = regex.exec(line)) !== null) {
      const ref = match[1].trim();
      if (isKnownFileRef(ref)) {
        fileRefs.push(ref);
      }
    }
  }

  const missing = [];
  let index = null; // perezoso: solo se camina el repo si una referencia no resuelve
  for (const rawRef of fileRefs) {
    const expanded = expandBraces(rawRef);
    // 1) intento directo desde la raíz (camino habitual, cero coste)
    if (expanded.every((ref) => fs.existsSync(path.join(projectRoot, ref)))) continue;
    // 2) índice del repo: brace ya expandido + resolución por sufijo (FL3)
    if (!index) index = createFileIndex(projectRoot);
    if (!expanded.every((ref) => referenceExists(projectRoot, ref, index))) {
      missing.push(rawRef);
    }
  }

  if (missing.length > 0) {
    process.stdout.write(`❌ (${missing.length} missing)\n`);
    return { passed: false, output: `Missing files referenced in FEATURES.md:\n${missing.map(f => `  - ${f}`).join("\n")}` };
  }

  process.stdout.write(`✅ (${fileRefs.length} references checked)\n`);
  return { passed: true, output: `${fileRefs.length} file references checked, all exist` };
}

module.exports = { checkFeaturesFiles, expandBraces, createFileIndex, referenceExists, latestEntryLines };
