/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Harness Sync — motor de sincronización de plantilla (CJS testeable, patrón validate.js/evidence.js).
 *
 * Direcciones soportadas (el motor es agnóstico; la dirección la define --src):
 *   - StreetMove → skeleton (upstream, flujo histórico)
 *   - skeleton  → clon (upgrade path post-clon)
 *
 * Contratos:
 *   - manifest  : harness-manifest.json { copy[], review[], never[] } (rutas relativas;
 *                 entrada con "/" final = directorio recursivo). copy ∩ review ∩ never = ∅.
 *   - estado    : .validation/sync-state.json v2 { version, sources: { [srcId]: { last_src_sha, synced_at } } }
 *                 con migración retrocompatible desde el formato viejo { last_src_sha, synced_at }.
 *   - copy      : se sobrescriben en destino; review: jamás se copian → reporte con diff del
 *                 SRC desde el último sync (port manual, whitelabel intacto); never: no se toca.
 *   - apply     : solo se stagean los archivos COPY copiados + el estado (NUNCA git add -A).
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const MANIFEST_NAME = "harness-manifest.json";
const STATE_VERSION = 2;
const SHA_RE = /^[0-9a-f]{7,40}$/i;

/** Carga y valida el manifest; lanza si falta o si las listas no son disjuntas. */
function loadManifest(projectRoot, fsImpl = fs) {
  const p = path.join(projectRoot, MANIFEST_NAME);
  if (!fsImpl.existsSync(p)) throw new Error(`Manifest no encontrado: ${p}`);
  let raw;
  try {
    raw = JSON.parse(fsImpl.readFileSync(p, "utf-8"));
  } catch {
    throw new Error(`Manifest inválido (JSON): ${p}`);
  }
  for (const key of ["copy", "review", "never"]) {
    const arr = raw[key];
    if (!Array.isArray(arr) || arr.some((x) => typeof x !== "string" || !x || x.startsWith("/"))) {
      throw new Error(`Manifest: "${key}" debe ser array de rutas relativas sin "/" inicial`);
    }
  }
  const overlap = (a, b) => a.filter((x) => b.includes(x));
  const cr = overlap(raw.copy, raw.review);
  const cn = overlap(raw.copy, raw.never);
  const rn = overlap(raw.review, raw.never);
  if (cr.length || cn.length || rn.length) {
    throw new Error(
      `Manifest: las listas deben ser disjuntas (copy∩review=[${cr}] copy∩never=[${cn}] review∩never=[${rn}])`
    );
  }
  return { copy: raw.copy, review: raw.review, never: raw.never };
}

/** Id estable de una fuente = basename de su ruta resuelta (override con --src-id). */
function srcIdFor(srcPath) {
  return path.basename(path.resolve(srcPath));
}

/**
 * Normaliza el estado al formato v2. El formato viejo { last_src_sha, synced_at }
 * pertenecía al único fluente que existía (StreetMove) → se migra bajo legacySrcId.
 */
function normalizeState(raw, legacySrcId) {
  if (raw && typeof raw === "object" && raw.sources && typeof raw.sources === "object") {
    return { version: STATE_VERSION, sources: { ...raw.sources } };
  }
  if (raw && typeof raw === "object" && typeof raw.last_src_sha === "string") {
    return {
      version: STATE_VERSION,
      sources: { [legacySrcId]: { last_src_sha: raw.last_src_sha, synced_at: raw.synced_at || null } },
    };
  }
  return { version: STATE_VERSION, sources: {} };
}

function getState(state, srcId) {
  const s = state.sources && state.sources[srcId];
  return s && typeof s === "object" ? { ...s } : { last_src_sha: null, synced_at: null };
}

/** Devuelve un estado nuevo actualizado SOLO para srcId (las otras fuentes quedan intactas). */
function withUpdate(state, srcId, patch) {
  const sources = { ...(state.sources || {}) };
  sources[srcId] = { ...getState(state, srcId), ...patch };
  return { version: STATE_VERSION, sources };
}

function classify({ srcExists, dstExists, bytesEqual }) {
  if (!srcExists) return "missing-in-src";
  if (dstExists && bytesEqual) return "same";
  return "pending";
}

/** Aplana las entradas del manifest: dirs ("/" final) → archivos recursivos; missing → flag. */
function expandEntries(entries, fsImpl = fs, root = "") {
  const out = [];
  for (const entry of entries) {
    if (!entry.endsWith("/")) {
      out.push({ rel: entry, entry, missing: !root || !fsImpl.existsSync(path.join(root, entry)) });
      continue;
    }
    const dirAbs = path.join(root, entry);
    if (!root || !fsImpl.existsSync(dirAbs)) {
      out.push({ rel: entry, entry, missing: true });
      continue;
    }
    const walk = (abs, relBase) => {
      for (const e of fsImpl.readdirSync(abs, { withFileTypes: true })) {
        const rel = relBase + e.name;
        if (e.isDirectory()) walk(path.join(abs, e.name), rel + "/");
        else out.push({ rel, entry, missing: false });
      }
    };
    walk(dirAbs, entry);
  }
  return out;
}

/** Planifica COPY: same | pending | missing-in-src (byte-compare contra el destino). */
function planCopy(entries, srcRoot, dstRoot, fsImpl = fs) {
  return expandEntries(entries, fsImpl, srcRoot).map(({ rel, entry, missing }) => {
    if (missing) return { rel, entry, action: "missing-in-src" };
    const srcFile = path.join(srcRoot, rel);
    const dstFile = path.join(dstRoot, rel);
    const dstExists = fsImpl.existsSync(dstFile);
    const bytesEqual = dstExists && fsImpl.readFileSync(srcFile).equals(fsImpl.readFileSync(dstFile));
    return { rel, entry, action: classify({ srcExists: true, dstExists, bytesEqual }) };
  });
}

/** Copia los pendientes; devuelve las rutas efectivamente copiadas (para stage selectivo). */
function applyCopy(results, srcRoot, dstRoot, fsImpl = fs) {
  const copied = [];
  for (const r of results) {
    if (r.action !== "pending") continue;
    const dst = path.join(dstRoot, r.rel);
    fsImpl.mkdirSync(path.dirname(dst), { recursive: true });
    fsImpl.copyFileSync(path.join(srcRoot, r.rel), dst);
    r.action = "copied";
    copied.push(r.rel);
  }
  return copied;
}

function git(cwd, cmd, exec = execSync) {
  return exec(cmd, { cwd, encoding: "utf-8", stdio: ["pipe", "pipe", "pipe"] }).trim();
}

function isSha(sha) {
  return typeof sha === "string" && SHA_RE.test(sha);
}

/** HEAD del SRC (null si no es un repo git o git falla). */
function resolveSrcSha(src, exec = execSync) {
  try {
    return git(src, "git rev-parse HEAD", exec) || null;
  } catch {
    return null;
  }
}

/** Diff de un archivo en el SRC desde un SHA (null si sin cambios o SHA inválido/ausente). */
function diffSince(src, sinceSha, rel, exec = execSync) {
  if (sinceSha && !isSha(sinceSha)) return null;
  try {
    const range = sinceSha ? `${sinceSha}..HEAD` : "HEAD~5";
    const out = git(src, `git diff ${range} -- "${rel}"`, exec);
    return out || null;
  } catch {
    return null;
  }
}

/** Commits del SRC desde sinceSha (null si el SHA no existe en su historia). */
function countBehind(src, sinceSha, exec = execSync) {
  if (!isSha(sinceSha)) return null;
  try {
    const n = parseInt(git(src, `git rev-list --count ${sinceSha}..HEAD`, exec), 10);
    return Number.isNaN(n) ? null : n;
  } catch {
    return null;
  }
}

function shaExistsIn(src, sha, exec = execSync) {
  if (!isSha(sha)) return false;
  try {
    git(src, `git cat-file -e ${sha}^{commit}`, exec);
    return true;
  } catch {
    return false;
  }
}

/**
 * Planifica REVIEW: solo archivos presentes en SRC y con cambios desde el último sync.
 *  - sin estado previo → firstSync (el contenido del SRC está adaptado/generificado)
 *  - SHA previo ausente en la historia del SRC → shaMissing (aviso en el reporte)
 */
function planReview(entries, { srcRoot, dstRoot, lastSha, fsImpl = fs, exec = execSync }) {
  const out = [];
  for (const rel of entries) {
    if (!fsImpl.existsSync(path.join(srcRoot, rel))) continue;
    const dstExists = fsImpl.existsSync(path.join(dstRoot, rel));
    if (!lastSha) {
      if (dstExists) out.push({ rel, firstSync: true });
      continue;
    }
    const diff = diffSince(srcRoot, lastSha, rel, exec);
    if (diff) {
      out.push({ rel, diff, changedInSrc: true, isNewInSrc: !dstExists });
    } else if (!shaExistsIn(srcRoot, lastSha, exec)) {
      out.push({ rel, shaMissing: true, sinceSha: lastSha });
    }
  }
  return out;
}

function buildReport({ src, srcId, srcSha, lastSha, copyResults, reviewEntries, date }) {
  let md = "# Sync Report\n\n";
  md += `> Fuente: \`${src}\` (id: \`${srcId}\`)\n`;
  md += `> Fecha: ${date}\n`;
  md += `> SRC HEAD: \`${srcSha || "N/A"}\`\n`;
  md += `> Última sync: \`${lastSha || "primera vez"}\`\n\n`;

  md += "## COPY\n\n| Archivo | Acción |\n|---|---|\n";
  for (const r of copyResults) md += `| \`${r.rel}\` | ${r.action} |\n`;
  md += "\n";

  md += "## REVIEW (portar a mano)\n\n";
  if (!reviewEntries.length) {
    md += "Sin cambios nuevos en el proyecto fuente.\n";
  } else {
    for (const e of reviewEntries) {
      md += `### \`${e.rel}\`\n\n`;
      if (e.firstSync) {
        md += "Primera sync: archivo adaptado en el destino — revisar que el contenido fuente siga siendo compatible.\n";
      } else if (e.shaMissing) {
        md += `⚠️ El SHA \`${e.sinceSha}\` no existe en la historia del SRC — se omite el diff. Re-sincroniza con \`--apply\` para re-sincronizar el estado.\n`;
      } else {
        if (e.isNewInSrc) md += "🆕 Archivo nuevo en el SRC (no existe en el destino).\n\n";
        md += "```diff\n" + e.diff + "\n```\n";
      }
      md += "\n";
    }
  }
  return md;
}

/** Estado del check de desfase: up-to-date | behind | stale-unknown | no-state | no-git. */
function checkStatus({ srcSha, lastSha, behind }) {
  if (!srcSha) return { status: "no-git", message: "El SRC no es un repositorio git", exit: 0 };
  if (!lastSha) return { status: "no-state", message: "Sin estado de sync para esta fuente (primera vez)", exit: 0 };
  if (srcSha === lastSha) return { status: "up-to-date", message: "al día", exit: 0 };
  if (behind === null || behind === undefined) {
    return { status: "stale-unknown", message: "desfase (el SHA previo no está en la historia del SRC)", exit: 1 };
  }
  return { status: "behind", behind, message: `desfase: ${behind} commit(s) detrás de la plantilla`, exit: 1 };
}

module.exports = {
  MANIFEST_NAME,
  STATE_VERSION,
  loadManifest,
  srcIdFor,
  normalizeState,
  getState,
  withUpdate,
  classify,
  expandEntries,
  planCopy,
  applyCopy,
  diffSince,
  countBehind,
  shaExistsIn,
  resolveSrcSha,
  planReview,
  buildReport,
  checkStatus,
  isSha,
};
