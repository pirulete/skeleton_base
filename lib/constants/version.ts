/**
 * Versión visible del deploy (fix Fase 2.3 — badge en el footer).
 *
 * `APP_VERSION` se deriva de `package.json` (fuente única: no puede divergir
 * del release real). `BUILD_DATE` es la fecha del último bump de release y se
 * actualiza en el mismo commit que cambia la versión.
 */
import packageJson from "../../package.json";

export const APP_VERSION = `v${packageJson.version}`;

/** Fecha del último release (se actualiza junto al bump de package.json). */
export const BUILD_DATE = "2026-12-26";
