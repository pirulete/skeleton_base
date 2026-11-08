#!/usr/bin/env node

/**
 * sync-harness.mjs — CLI fino del sync de plantilla.
 * La lógica vive en lib/modules/harness/sync.js (CJS, unit-testeable).
 *
 * Direcciones (la define --src, el motor es agnóstico):
 *   - StreetMove → skeleton (upstream, flujo histórico)
 *   - skeleton  → clon     (upgrade path post-clon: --src <ruta-del-skeleton>)
 *
 * Uso:
 *   node scripts/sync-harness.mjs [--src <ruta>] [--src-id <id>] [--apply | --check]
 *
 *   --src      Ruta de la fuente (default: env STREETMOVE_SRC o ../StreetMove/StreetMoveWebsite)
 *   --src-id   Override del id de fuente (default: basename de --src)
 *   --dry-run  Muestra qué cambiaría sin tocar nada (default)
 *   --apply    Copia COPY + genera reporte REVIEW + actualiza estado por fuente + commit SELECTIVO
 *              (solo rutas del manifest — jamás `git add -A`: el WIP del destino queda intacto)
 *   --check    Solo reporta desfase vs la fuente (exit 1 si el destino está detrás)
 *
 * Manifest:  harness-manifest.json { copy[], review[], never[] } (dirs con "/" final = recursivos)
 * Estado:    .validation/sync-state.json v2 { version, sources: { [srcId]: { last_src_sha, synced_at } } }
 * Reporte:   production_artifacts/sync/YYYY-MM-DD/sync-report.md
 */
import { execSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

import sync from "../lib/modules/harness/sync.js";

const {
  loadManifest, srcIdFor, normalizeState, getState, withUpdate,
  planCopy, applyCopy, planReview, buildReport,
  resolveSrcSha, countBehind, checkStatus,
} = sync;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, "..");
const STATE_FILE = path.join(PROJECT_ROOT, ".validation", "sync-state.json");
const SYNC_ARTIFACTS_DIR = path.join(PROJECT_ROOT, "production_artifacts", "sync");
const SRC_DEFAULT = process.env.STREETMOVE_SRC || path.join(PROJECT_ROOT, "..", "StreetMove", "StreetMoveWebsite");

function argValue(flag) {
  const i = process.argv.indexOf(flag);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : null;
}

function readStateFile() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf-8"));
  } catch {
    return null;
  }
}

function main() {
  const args = process.argv.slice(2);
  const src = path.resolve(argValue("--src") || SRC_DEFAULT);
  const mode = args.includes("--check") ? "check" : args.includes("--apply") ? "apply" : "dry-run";
  // El formato viejo del estado (sin sources) solo existía para el flujo StreetMove.
  const legacySrcId = srcIdFor(SRC_DEFAULT);
  const srcId = argValue("--src-id") || srcIdFor(src);

  if (!fs.existsSync(src)) {
    console.error(`❌ Proyecto fuente no encontrado: ${src}`);
    console.error(`   Usa --src <ruta> o STREETMOVE_SRC`);
    process.exit(1);
  }

  const manifest = loadManifest(PROJECT_ROOT);
  const state = normalizeState(readStateFile(), legacySrcId);
  const lastSha = getState(state, srcId).last_src_sha || null;
  const srcSha = resolveSrcSha(src);

  console.log(`🔀 Sync harness`);
  console.log(`   Fuente:  ${src}`);
  console.log(`   Id:      ${srcId}`);
  console.log(`   Destino: ${PROJECT_ROOT}`);
  console.log(`   Modo:    ${mode}`);
  console.log(`   Manifest: ${manifest.copy.length} copy · ${manifest.review.length} review · ${manifest.never.length} never`);
  console.log(`   SRC HEAD:      ${srcSha || "N/A"}`);
  console.log(`   Última sync:   ${lastSha || "primera vez"} (${getState(state, srcId).synced_at || "-"})`);
  console.log("");

  // ── Modo check: solo desfase, sin tocar nada ──────────────────────────────
  if (mode === "check") {
    const behind = lastSha ? countBehind(src, lastSha) : null;
    const st = checkStatus({ srcSha, lastSha, behind });
    const icon = st.exit ? "⚠️ " : "✅";
    console.log(`  ${icon} ${srcId}: ${st.message}`);
    console.log(`     HEAD del SRC: ${srcSha || "N/A"} · último sync: ${lastSha || "nunca"}`);
    process.exit(st.exit);
  }

  // ── 1. COPY ───────────────────────────────────────────────────────────────
  const copyResults = planCopy(manifest.copy, src, PROJECT_ROOT);
  let copied = [];
  if (mode === "apply") {
    copied = applyCopy(copyResults, src, PROJECT_ROOT);
  }

  console.log("── Archivos COPY ──");
  for (const r of copyResults) {
    const icon =
      r.action === "same" ? "✅" :
      r.action === "copied" ? "✅ copiado" :
      r.action === "pending" ? "🔄 se copiaría" : "⚠️ falta en SRC";
    console.log(`  ${icon}  ${r.rel}`);
  }
  console.log("");

  // ── 2. REVIEW (diff del SRC desde la última sync → portar a mano) ─────────
  const reviewEntries = planReview(manifest.review, { srcRoot: src, dstRoot: PROJECT_ROOT, lastSha });

  console.log(`── Archivos REVIEW (cambios en SRC desde ${lastSha || "HEAD~5"} para portar a mano) ──`);
  if (reviewEntries.length === 0) {
    console.log("  (sin cambios nuevos en el proyecto fuente)");
  } else {
    for (const e of reviewEntries) {
      const tag = e.firstSync ? "  (primera sync — revisar adaptación)" :
                  e.shaMissing ? "  (⚠️ SHA ausente en SRC)" :
                  e.isNewInSrc ? "  (nuevo en el SRC)" : "";
      console.log(`  🔍  ${e.rel}${tag}`);
    }
  }
  console.log("");

  // ── 3. Reporte + estado + commit (solo si hay trabajo real o avanza el SHA) ──
  const hasPending = copyResults.some((r) => r.action === "pending" || r.action === "copied");
  const shaChanged = Boolean(srcSha) && srcSha !== lastSha;
  // Idempotencia: sin copias pendientes, sin review y sin SHA nuevo → nada que
  // reportar ni commitear (si no, synced_at reescrito = un commit por apply).
  const nothingToDo = reviewEntries.length === 0 && !hasPending && !(mode === "apply" && shaChanged);
  if (nothingToDo) {
    console.log("📄 Sin cambios pendientes — no se genera reporte.");
  } else {
    const dateDir = new Date().toISOString().split("T")[0];
    const reportDir = path.join(SYNC_ARTIFACTS_DIR, dateDir);
    fs.mkdirSync(reportDir, { recursive: true });
    const reportPath = path.join(reportDir, "sync-report.md");
    const md = buildReport({
      src, srcId, srcSha, lastSha, copyResults, reviewEntries,
      date: new Date().toISOString(),
    });
    fs.writeFileSync(reportPath, md, "utf-8");
    console.log(`📄 Reporte: ${reportPath}`);

    if (mode === "apply") {
      const next = withUpdate(state, srcId, {
        last_src_sha: srcSha || lastSha,
        synced_at: new Date().toISOString(),
      });
      fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
      fs.writeFileSync(STATE_FILE, JSON.stringify(next, null, 2) + "\n");
      console.log(`💾 Estado actualizado para '${srcId}' (.validation/sync-state.json)`);

      // Commit SELECTIVO: solo lo que este sync escribió (rutas COPY + estado).
      // Nunca `git add -A`: en un clon con WIP de dominio arrastraría trabajo ajeno.
      const stagePaths = [...copied, ".validation/sync-state.json"];
      const gitErr = (e) => String((e && (e.stderr || e.message)) || "").trim();
      try {
        execSync(`git add -- ${stagePaths.map((p) => JSON.stringify(p)).join(" ")}`, {
          cwd: PROJECT_ROOT, stdio: ["pipe", "pipe", "pipe"],
        });
      } catch (e) {
        console.error(`⚠️  git add falló: ${gitErr(e)}`);
      }
      try {
        execSync(`git commit -q -m ${JSON.stringify(`chore(sync): harness desde ${srcId}`)}`, {
          cwd: PROJECT_ROOT, stdio: ["pipe", "pipe", "pipe"],
        });
        console.log("✅ Commit de sync creado (solo rutas del manifest)");
      } catch (e) {
        const msg = gitErr(e);
        if (/nothing to commit/i.test(msg)) console.log("ℹ️  Sin cambios que committear");
        else console.error(`⚠️  git commit falló: ${msg}`);
      }
    }
  }

  if (mode === "dry-run") {
    console.log("");
    console.log("ℹ️  Modo dry-run: no se modificó nada. Usa --apply para copiar COPY + generar reporte.");
  }
}

main();
