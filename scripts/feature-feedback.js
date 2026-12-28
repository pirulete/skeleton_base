#!/usr/bin/env node
/**
 * feature-feedback.js
 *
 * Cierra el loop de negocio (Loop Engineering Gap 4, port de
 * StreetMove/scripts/feature-feedback.js adaptado al formato actual de
 * FEATURES.md del skeleton).
 *
 * Parsea FEATURES.md y reporta las features `released` que NO registran
 * feedback post-release, para pedir feedback y decidir si la feature cumplió
 * (se usa) o debe ajustarse/deprecar.
 *
 * Formato de feedback a agregar en la entry de la feature (sección nueva):
 *
 *   ### Feedback
 *
 *   > **Fecha:** YYYY-MM-DD
 *   > **Estado:** usada | parcial | no usada
 *   > **Decisión:** mantener | ajustar | deprecar
 *   > **Nota:** (opcional)
 *
 * Adaptaciones respecto a StreetMove:
 *   - Formato de entry del skeleton: `## ✨ Título — YYYY-MM-DD` (o `(YYYY-MM-DD)`
 *     en entries viejas) + bloquequote una línea por clave:
 *     `> status:`, `> date:`, `> change_id:`, `> module:`.
 *   - `--days N` = ventana hacia ATRÁS (solo entradas de los últimos N días,
 *     default 30) en vez del `--min-days` mínimo de antigüedad de StreetMove.
 *   - Sin `--dry`: el script nunca escribe archivos, solo imprime a stdout.
 *
 * Uso:
 *   node scripts/feature-feedback.js [--days 30] [--json]
 *
 * Exit codes:
 *   0  OK (reporte generado o sin pendientes)
 *   1  Error de lectura de FEATURES.md o de argumentos
 */

/* eslint-disable @typescript-eslint/no-require-imports -- script CJS intencional */
"use strict";

const fs = require("fs");
const path = require("path");

const FEATURES_FILE = path.join(process.cwd(), "FEATURES.md");

const HELP = `Usage: node scripts/feature-feedback.js [opciones]

Lista las features released de FEATURES.md que todavía no registran la
sección de feedback post-release, para pedirla al equipo.

Opciones:
  --days <n>   Solo entradas de los últimos N días (default 30)
  --json       Reporte estructurado JSON en stdout
  --help, -h   Muestra esta ayuda

Exit codes:
  0  OK   1  error de lectura / argumentos
`;

function today() {
  return new Date().toISOString().slice(0, 10);
}

/** Días transcurridos desde dateStr (YYYY-MM-DD) hasta refDate; null si no parsea. */
function daysSince(dateStr, refDate) {
  if (!dateStr) return null;
  const d = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  const ref = refDate ? new Date(`${refDate}T00:00:00Z`) : new Date();
  if (Number.isNaN(ref.getTime())) return null;
  return Math.floor((ref.getTime() - d.getTime()) / 86_400_000);
}

// Lee una clave del bloquequote de metadata. Soporta el formato del skeleton
// (`> status: released`) y el de StreetMove (`> **Status:** released` — el
// colon vive DENTRO del negrita, por eso el `\*{0,2}` también tras el `:`).
function metaValue(lines, keys) {
  for (const line of lines) {
    const m = line.match(/^>\s*\*{0,2}([a-zA-Z_ ]+?)\*{0,2}:\s*\*{0,2}\s*(.+)$/);
    if (!m) continue;
    const key = m[1].trim().toLowerCase().replace(/\s+/g, "_");
    if (keys.includes(key)) return m[2].trim().replace(/^`|`$/g, "");
  }
  return null;
}

// Sección de feedback: encabezado `### Feedback ...` o línea `Feedback:`
// (opcionalmente en blockquote/negrita). Una mención en prosa ("Feedback con
// Sonner" a mitad de línea) NO cuenta.
function hasFeedbackSection(lines) {
  return lines.some(
    (line) =>
      /^#{2,4}\s+Feedback\b/i.test(line) ||
      /^\s*>?\s*\*{0,2}Feedback:\*{0,2}\s*/i.test(line),
  );
}

// Extrae título y fecha de un header `## ✨ ... — YYYY-MM-DD` o `## ✨ ... (YYYY-MM-DD)`
function parseHeader(line) {
  const dateMatch = line.match(/(\d{4}-\d{2}-\d{2})\)?\s*$/);
  const base = line.replace(/^##\s+/, "").replace(/^✨\s*/, "");
  if (!dateMatch) return { title: base.trim(), date: null };
  const title = base
    .replace(/\(\d{4}-\d{2}-\d{2}\)\s*$/, "")
    .replace(/[—-]\s*\d{4}-\d{2}-\d{2}\s*$/, "")
    .trim();
  return { title, date: dateMatch[1] };
}

/**
 * Parsea FEATURES.md y extrae todas las entries con su metadata.
 * Ignora los headers que vivan dentro de bloques de código (``` ... ```).
 *
 * @param {string} content
 * @returns {Array<{title:string,date:string|null,status:string|null,changeId:string|null,module:string|null,hasFeedback:boolean}>}
 */
function parseFeatures(content) {
  const features = [];
  const lines = String(content || "").split("\n");
  let current = null;
  let inFence = false;

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const isHeader = /^##\s+/.test(line);
    if (isHeader) {
      if (current) features.push(current);
      const { title, date } = parseHeader(line);
      current = {
        title,
        date,
        status: null,
        changeId: null,
        module: null,
        hasFeedback: false,
        bodyLines: [],
      };
      continue;
    }
    if (!current) continue;
    current.bodyLines.push(line);
  }
  if (current) features.push(current);

  // Metadata y feedback viven en el cuerpo de la entry (hasta el siguiente ##)
  for (const f of features) {
    // `> **Status:** released | **Release:** v0.2 | ...` → solo el primer campo
    const rawStatus = metaValue(f.bodyLines, ["status"]);
    f.status = rawStatus ? rawStatus.split("|")[0].trim() : null;
    f.changeId = metaValue(f.bodyLines, ["change_id"]);
    f.module = metaValue(f.bodyLines, ["module"]);
    const metaDate = metaValue(f.bodyLines, ["date"]);
    if (metaDate && /^\d{4}-\d{2}-\d{2}$/.test(metaDate)) f.date = metaDate;
    f.hasFeedback = hasFeedbackSection(f.bodyLines);
    delete f.bodyLines; // el resultado no expone el crudo
  }

  return features;
}

/**
 * Features `released` SIN feedback dentro de la ventana `--days`.
 *
 * @param {string} content  contenido de FEATURES.md
 * @param {{ days?: number, refDate?: string }} [opts]
 * @returns {Array<{title:string,date:string,ageDays:number,changeId:string|null,module:string|null,status:string}>}
 */
function findFeaturesPendingFeedback(content, opts = {}) {
  const days = Number.isFinite(Number(opts.days)) ? Number(opts.days) : 30;
  const refDate = opts.refDate || today();

  return parseFeatures(content)
    .filter((f) => f.status && f.status.toLowerCase() === "released")
    .filter((f) => !f.hasFeedback)
    .map((f) => ({ ...f, ageDays: daysSince(f.date, refDate) }))
    .filter((f) => f.ageDays !== null && f.ageDays >= 0 && f.ageDays <= days)
    .map(({ title, date, ageDays, changeId, module, status }) => ({
      title,
      date,
      ageDays,
      changeId,
      module,
      status,
    }));
}

/** Reporte markdown accionable (tabla + plantilla de feedback a agregar). */
function buildReport(features, opts = {}) {
  const lines = [
    `🗒️  Feedback post-release — features released sin feedback`,
    ``,
    `> **Ventana:** últimos ${Number.isFinite(Number(opts.days)) ? Number(opts.days) : 30} días`,
    ``,
  ];
  if (!Array.isArray(features) || features.length === 0) {
    lines.push("No hay features pendientes de feedback. 🎉");
    return lines.join("\n");
  }
  lines.push(`| Feature | Fecha | Días | Módulo | Change ID |`);
  lines.push(`|---------|-------|------|--------|-----------|`);
  for (const f of features) {
    lines.push(
      `| ${String(f.title || "").replace(/\|/g, "\\|")} | ${f.date} | ${f.ageDays} | ${f.module || "—"} | ${f.changeId || "—"} |`,
    );
  }
  lines.push(``);
  lines.push(`Agrega a cada feature la sección ${"`### Feedback`"} con:`);
  lines.push(`**Estado:** usada | parcial | no usada y **Decisión:** mantener | ajustar | deprecar.`);
  return lines.join("\n");
}

function parseArgs(argv) {
  const args = { days: 30, json: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = argv[i + 1];
    switch (k) {
      case "--days":
        args.days = Number(v);
        i++;
        break;
      case "--json":
        args.json = true;
        break;
      case "--help":
      case "-h":
        args.help = true;
        break;
      default:
        break;
    }
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(HELP);
    process.exit(0);
  }
  if (!Number.isFinite(args.days) || args.days < 1) {
    console.error("❌  Argumento inválido: --days debe ser un número >= 1.");
    process.exit(1);
  }

  let content;
  try {
    content = fs.readFileSync(FEATURES_FILE, "utf-8");
  } catch (err) {
    console.error(`❌  No se pudo leer ${FEATURES_FILE}: ${err.message}`);
    process.exit(1);
  }

  const pending = findFeaturesPendingFeedback(content, { days: args.days });

  if (args.json) {
    console.log(
      JSON.stringify(
        { generatedAt: new Date().toISOString(), days: args.days, total: pending.length, pending },
        null,
        2,
      ),
    );
  } else {
    console.log(buildReport(pending, { days: args.days }));
    console.log(`\n📝  Total pendientes: ${pending.length}`);
  }
  process.exit(0);
}

if (require.main === module) {
  main();
}

module.exports = {
  daysSince,
  metaValue,
  hasFeedbackSection,
  parseHeader,
  parseFeatures,
  findFeaturesPendingFeedback,
  buildReport,
  parseArgs,
  FEATURES_FILE,
};
