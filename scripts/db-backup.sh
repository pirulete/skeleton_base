#!/usr/bin/env bash
# db-backup.sh — Backup diario de NeonDB (pg_dump -Fc + gzip) → Vercel Blob privado.
# Corre en GitHub Actions (.github/workflows/db-backup.yml), schedule '0 5 * * *' UTC.
#
# IMPORTANTE: DATABASE_BACKUP_URL debe ser la URL DIRECTA (unpooled, "Direct" en la
# consola de Neon). pg_dump NO funciona con la URL "-pooler" (PgBouncer en modo
# transaction no soporta el protocolo de custom format de pg_dump).
#
# DRY_RUN=1 (ajuste M4 del design-review de la Fase O):
#   - bypasa los checks de DATABASE_BACKUP_URL / BLOB_READ_WRITE_TOKEN;
#   - fallback de la URL: DATABASE_BACKUP_URL:-$DATABASE_URL;
#   - tras verificar integridad imprime resumen y exit 0 (sin upload ni prune).
#
# Nunca imprimir DATABASE_BACKUP_URL ni BLOB_READ_WRITE_TOKEN en los logs.
# CHANGE_ID: 2026-11-01-tooling-infra
set -euo pipefail

err() { echo "::error::$1"; exit 1; }
BLOB_API="https://blob.vercel-storage.com"
DRY_RUN="${DRY_RUN:-0}"

# --- Env vars requeridas (repo secrets de GitHub) — salvo en DRY_RUN ---
if [ "$DRY_RUN" = "1" ]; then
  DATABASE_BACKUP_URL="${DATABASE_BACKUP_URL:-${DATABASE_URL:-}}"
else
  if [ -z "${DATABASE_BACKUP_URL:-}" ]; then
    err "DATABASE_BACKUP_URL no está configurada (repo secret de GitHub) — backup abortado"
  fi
  if [ -z "${BLOB_READ_WRITE_TOKEN:-}" ]; then
    err "BLOB_READ_WRITE_TOKEN no está configurada (repo secret de GitHub) — backup abortado"
  fi
fi

BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
BACKUP_PREFIX="${BACKUP_PREFIX:-skeleton}"
BLOB_DIR="${BACKUP_PREFIX}-backups"
DATE="$(date -u +%Y-%m-%d)"
FILE="${BACKUP_PREFIX}-backup-${DATE}.dump.gz"

# --- 1) Dump (nombre determinístico: permite overwrite si se re-corre el mismo día) ---
echo "Generando dump (${FILE})..."
pg_dump -Fc --no-owner --no-acl "$DATABASE_BACKUP_URL" | gzip > "$FILE" \
  || err "pg_dump falló — no se subió ningún dump"

# --- 2) Verificación de integridad — NUNCA subir un dump corrupto ---
gzip -t "$FILE" \
  || err "Verificación gzip -t falló: dump corrupto — no se sube"
gunzip -c "$FILE" | pg_restore --list > /dev/null \
  || err "Verificación pg_restore --list falló: dump inválido — no se sube"
echo "Integridad OK (gzip -t + pg_restore --list)"

# --- DRY_RUN: resumen y fin (sin upload ni prune) ---
if [ "$DRY_RUN" = "1" ]; then
  echo "── Resumen (DRY_RUN) ──"
  echo "Dump: ${FILE} ($(du -h "$FILE" | cut -f1)) — $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "DRY_RUN=1 — upload y prune omitidos (integridad verificada OK)"
  rm -f "$FILE"
  exit 0
fi

# --- 3) Upload a Vercel Blob (REST API, x-add-random-suffix: 0 = nombre determinístico) ---
echo "Subiendo ${FILE} a ${BLOB_DIR}/..."
curl -fsS -X PUT \
  -H "Authorization: ${BLOB_READ_WRITE_TOKEN}" \
  -H "x-add-random-suffix: 0" \
  --data-binary "@${FILE}" \
  "${BLOB_API}/${BLOB_DIR}/${FILE}" > /dev/null \
  || err "Upload a Vercel Blob falló"
echo "Upload OK"

# --- 4) Retención: purgar blobs con fecha anterior a hoy - BACKUP_RETENTION_DAYS ---
# La API REST de Vercel Blob borra con POST /delete + body {"urls":[...]} (mismo
# endpoint que usa el SDK @vercel/blob) — un solo request por lote.
echo "Aplicando retención (${BACKUP_RETENTION_DAYS} días)..."
CUTOFF="$(date -u -d "-${BACKUP_RETENTION_DAYS} days" +%Y-%m-%d)"
LIST_JSON="$(curl -fsS \
  -H "Authorization: ${BLOB_READ_WRITE_TOKEN}" \
  "${BLOB_API}?limit=1000")" \
  || err "Listado de blobs falló"

# capture() sin match produce stream vacío → el blob sin fecha se excluye solo.
DELETE_PAYLOAD="$(jq -c --arg dir "${BLOB_DIR}/" --arg cutoff "${CUTOFF}" \
  '{urls: [ .blobs[]?
            | select(.pathname | startswith($dir))
            | (.pathname | capture("(?<d>[0-9]{4}-[0-9]{2}-[0-9]{2})").d) as $d
            | select($d < $cutoff)
            | .url ]}' <<< "$LIST_JSON")"
PURGED="$(jq '.urls | length' <<< "$DELETE_PAYLOAD")"

if [ "$PURGED" -gt 0 ]; then
  curl -fsS -X POST \
    -H "Authorization: ${BLOB_READ_WRITE_TOKEN}" \
    -H "Content-Type: application/json" \
    --data "$DELETE_PAYLOAD" \
    "${BLOB_API}/delete" > /dev/null \
    || echo "::warning::No se pudieron purgar ${PURGED} blobs (continuando)"
  echo "Purgados: ${PURGED}"
else
  echo "Sin blobs antiguos para purgar"
fi

# --- 5) Resumen (sin secretos ni URL de la DB en los logs) ---
echo "── Resumen ──"
echo "Dump: ${FILE} ($(du -h "$FILE" | cut -f1)) — $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "Retención: ${BACKUP_RETENTION_DAYS} días (cutoff ${CUTOFF}) — blobs purgados: ${PURGED}"
