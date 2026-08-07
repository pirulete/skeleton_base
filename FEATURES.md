# FEATURES — Registro de Cambios

## ✨ Harness Sync: mejoras genéricas desde StreetMove (2026-08-02)

> status: released
> release: v0.2
> date: 2026-08-02
> change_id: 2026-08-02-harness-improvements
> module: api
> tags: [harness, coverage, ci, tests, tooling]

### Problema

El skeleton se mantiene sincronizado con el harness de StreetMove (proyecto fuente). Al comparar el fuente con la última sync (`d2a8cb2b`), aparecieron mejoras genéricas del harness no portadas: gate de cobertura con baseline por módulo, baseline de cantidad de tests, fallback a `gh` CLI en el script de espera de CI, declaración de `engines`/`packageManager`, y una plantilla de hoja de trabajo retomable para tareas interrumpibles.

### Solución Implementada

- **Gate `--coverage`**: amplía el radar de cobertura a `app/api/`, `components/` y `hooks/` (antes solo `lib/`) y detecta regresiones >3% por módulo contra `.validation/coverage-baseline.json`. Usa `jest.coverage.config.js` (sin thresholds duros) y reporta baseline forward-looking.
- **Baseline de tests**: `validate-harness.js` registra el conteo de tests en `.validation/baseline.json` y expone `test_coverage_delta` en `.validation/status.json`. Comando de unit tests con `pipefail` + `maxBuffer` 64MB.
- **Fallback `gh` CLI**: `wait-for-ci.js` intenta `gh api` cuando GitHub API devuelve 401/403/404 sin token (repos privados autenticados vía `gh auth login`).
- **`engines`/`packageManager`** en `package.json` (node >=22, pnpm >=9).
- **`.agents/templates/task-worksheet.md`**: plantilla para tareas interrumpibles (timeout/contexto) — qué se hizo, qué queda, cómo validar. Adaptada al whitelabel (sin gates AOSE del fuente).
- **Regla de cobertura** documentada en `AGENTS.md` y `.agents/agents.md`: no reducir cobertura del módulo afectado >3% sin justificación.

### Archivos Modificados

- `scripts/validate-harness.js`
- `scripts/wait-for-ci.js`
- `jest.coverage.config.js` (nuevo)
- `package.json`
- `.agents/templates/task-worksheet.md` (nuevo)
- `AGENTS.md`
- `.agents/agents.md`
- `tests/unit/wait-for-ci.test.ts` (nuevo)
- `tests/unit/harness-baseline.test.ts` (nuevo)
- `production_artifacts/2026-08-02-harness-improvements/sync-report.md`

### Tests

- `tests/unit/wait-for-ci.test.ts` — 22 tests (fallback gh CLI + regresión de API checks).
- `tests/unit/harness-baseline.test.ts` — 10 tests (extractTestCount, delta de tests, regresión de cobertura).

### Variables de Entorno

Ninguna nueva.
