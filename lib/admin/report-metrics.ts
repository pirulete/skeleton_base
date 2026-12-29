/**
 * Métricas puras de `/admin/reports` (reportes con recharts — punto 1 de la
 * hoja de ruta).
 *
 * Por qué existe: la página es un RSC que carga filas crudas (audit_logs y
 * users) y necesita series listas para recharts. Toda la agregación vive acá
 * como funciones PURAS (cero imports de DB, cero fechas "ahora" hardcodeadas):
 * se unit-testean con fixtures en memoria sin tocar NeonDB.
 *
 * Convención de fechas: sin `Intl` y sin `toLocale*` → el server y el client
 * nunca divergen (mismo criterio que `formatDateTime` de
 * `components/admin/audit/audit-table.tsx`). Los días se agrupan en **UTC**
 * (`toISOString`) para que el resultado sea determinista sin importar la TZ
 * del host.
 */

import {
  AUDIT_CATEGORIES,
  AUDIT_CATEGORY_IDS,
  isGenericAction,
  type AuditCategoryId,
} from "@/lib/audit/audit-categories";

/** Fila mínima de auditoría que consume la agregación (`AuditLogSafe` es superset). */
export type AuditMetricRow = {
  action: string;
  entityName: string;
  createdAt: Date | string;
};

/** Dato listo para recharts: `{ label, count }`. */
export type ReportDatum = { label: string; count: number };

/** Dato de la serie diaria: conserva la key `YYYY-MM-DD` para testear/agrupar. */
export type DayDatum = ReportDatum & { day: string };

/** Dato de la serie por categoría (`AuditCategoryId` para debuggear/tests). */
export type CategoryDatum = ReportDatum & { id: AuditCategoryId };

/** Dato de la serie por estado de usuario. */
export type StatusDatum = { status: string; count: number };

/** Estados del enum de usuario, en el orden en que se grafican. */
export const USER_STATUS_ORDER = ["TEMPORARY", "ACTIVE", "LOCKED"] as const;

/** Clave de día `YYYY-MM-DD` en UTC; `null` si la fecha es inválida. */
function dayKey(value: Date | string): string | null {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

/** Label `dd/MM` derivado de la key (string puro, sin Intl). */
function dayLabel(key: string): string {
  const [, month, day] = key.split("-");
  if (!month || !day) return key;
  return `${day}/${month}`;
}

/** Comparador determinista de strings (sin `localeCompare`, sin locale del host). */
function compareStrings(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * Actividad por día: cuenta filas por key UTC dentro de la ventana
 * `[hoy - (days-1), hoy]` y devuelve **todas** las días (zero-fill) para que
 * el eje X del BarChart muestre días sin actividad en lugar de saltarlos.
 *
 * Filas fuera de la ventana o con fecha inválida se ignoran (nunca inventan
 * datos).
 */
export function groupAuditByDay(
  rows: AuditMetricRow[],
  days: number,
  now: Date = new Date()
): DayDatum[] {
  const totalDays = Math.max(0, Math.floor(days));
  if (totalDays === 0) return [];

  // Ventana en días calendario UTC: aritmética de ms puro (sin DST en UTC).
  const keys: string[] = [];
  for (let i = totalDays - 1; i >= 0; i--) {
    const key = dayKey(new Date(now.getTime() - i * 86_400_000));
    if (key) keys.push(key);
  }
  if (keys.length === 0) return [];

  const window = new Set(keys);
  const counts = new Map<string, number>(keys.map((key) => [key, 0]));
  for (const row of rows) {
    const key = dayKey(row.createdAt);
    if (!key || !window.has(key)) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return keys.map((key) => ({
    day: key,
    label: dayLabel(key),
    count: counts.get(key) ?? 0,
  }));
}

/**
 * Clasifica una fila en la taxonomía de `lib/audit/audit-categories.ts`
 * replicando la semántica del query builder (`categoryCondition`):
 * action específico **OR** (action genérico CREATE/UPDATE/DELETE + entity).
 *
 * Orden = `AUDIT_CATEGORY_IDS` (primera categoría que matchea gana; el orden
 * importa porque `TERMS_ACCEPTED` está en `auth.actions` aunque su entity
 * también aparezca en otras listas). `other` es la negación honesta: todo lo
 * que no matchea (incl. action types futuros aún no categorizados) cae ahí.
 */
function classifyAuditRow(row: AuditMetricRow): AuditCategoryId {
  for (const id of AUDIT_CATEGORY_IDS) {
    if (id === "other") continue;
    const def = AUDIT_CATEGORIES[id];
    if (def.actions.includes(row.action)) return id;
    if (isGenericAction(row.action) && def.entities.includes(row.entityName)) return id;
  }
  return "other";
}

/**
 * Eventos por categoría: usa la taxonomía oficial (7 categorías) y devuelve
 * solo las categorías con eventos, ordenadas por count desc (desempate por el
 * orden estable de la taxonomía). Vacío → `[]` → la página muestra empty state.
 */
export function countByCategory(rows: AuditMetricRow[]): CategoryDatum[] {
  const counts = new Map<AuditCategoryId, number>();
  for (const row of rows) {
    const id = classifyAuditRow(row);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }

  const order = new Map<string, number>(AUDIT_CATEGORY_IDS.map((id, index) => [id, index]));
  return [...counts.entries()]
    .map(([id, count]) => ({ id, label: AUDIT_CATEGORIES[id].label, count }))
    .sort((a, b) => b.count - a.count || (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}

/**
 * Top-N acciones por frecuencia. Desempate alfabético determinista (no
 * depende de la orden de llegada ni del locale): un empate en el corte del
 * top-N siempre corta en el mismo lugar.
 *
 * `n <= 0` → `[]`; `n` mayor que acciones distintas → todas.
 */
export function topActions(rows: AuditMetricRow[], n: number): ReportDatum[] {
  const limit = Math.max(0, Math.floor(n));
  if (limit === 0) return [];

  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = row.action.trim() || "(sin acción)";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || compareStrings(a.label, b.label))
    .slice(0, limit);
}

/**
 * Usuarios por estado: los 3 estados del enum **siempre presentes** (0 si no
 * hay filas — patrón de `countUsersByRole`) + cualquier estado fuera del enum
 * (varchar en DB) agregado al final, para no ocultar datos inesperados.
 */
export function countUsersByStatus(rows: Array<{ status: string }>): StatusDatum[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = row.status || "(sin estado)";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const known = USER_STATUS_ORDER.map((status) => ({
    status,
    count: counts.get(status) ?? 0,
  }));

  const unknown = [...counts.entries()]
    .filter(([status]) => !(USER_STATUS_ORDER as readonly string[]).includes(status))
    .map(([status, count]) => ({ status, count }))
    .sort((a, b) => compareStrings(a.status, b.status));

  return [...known, ...unknown];
}

// ── Ventana de fechas y drill-down (Fase 4 — filtros de reportes) ────────────

/** Día calendario en ms (UTC, sin DST). */
const DAY_MS = 86_400_000;

/**
 * Parsea `YYYY-MM-DD` (fecha calendario UTC) → Date a las 00:00 UTC.
 * `null`/vacío/inválido → null. Nunca lanza (los inputs vienen de la URL).
 */
export function parseDay(value: string | undefined | null): Date | null {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  // Date.UTC desborda sin quejarse (2026-13-45 → 2027-02-14) → validamos
  // los rangos antes de construir la fecha.
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(Number(m[1]), month - 1, day));
  return Number.isNaN(date.getTime()) ? null : date;
}

export type ReportWindow = {
  /** Inclusivo, 00:00 UTC. */
  from: Date;
  /** Inclusivo, 00:00 UTC (día de `to`). */
  to: Date;
  /** `to` fin de día (para el filtro `lte` de createdAt). */
  toEndOfDay: Date;
  /** Cantidad de días calendario de la ventana (para zero-fill). */
  days: number;
  /** true si la URL traía fechas mal formadas o un rango invertido. */
  invalid: boolean;
};

/**
 * Ventana [from, to] de los reportes a partir de los searchParams.
 * - Sin fechas → últimos `defaultDays` días (30) terminando hoy.
 * - Con fechas válidas → el rango elegido (from > to ⇒ inválido → default).
 * - Fechas mal formadas en la URL ⇒ `invalid: true` (la página lo muestra y
 *   usa el default; nunca un 500 ni un rango inventado en silencio).
 */
export function resolveWindow(
  fromParam?: string | null,
  toParam?: string | null,
  now: Date = new Date(),
  defaultDays = 30
): ReportWindow {
  const parsedFrom = fromParam ? parseDay(fromParam) : null;
  const parsedTo = toParam ? parseDay(toParam) : null;
  const inverted = Boolean(parsedFrom && parsedTo && parsedFrom > parsedTo);
  const invalid =
    Boolean(fromParam && !parsedFrom) || Boolean(toParam && !parsedTo) || inverted;

  const todayKey = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );
  const to = parsedTo && !invalid ? parsedTo : todayKey;
  const from =
    parsedFrom && !invalid && parsedFrom <= to
      ? parsedFrom
      : new Date(to.getTime() - (defaultDays - 1) * DAY_MS);

  const days = Math.round((to.getTime() - from.getTime()) / DAY_MS) + 1;
  return {
    from,
    to,
    toEndOfDay: new Date(to.getTime() + DAY_MS - 1),
    days,
    invalid,
  };
}

/**
 * Formato `dd/MM` para el detalle (sin Intl — misma convención que el eje X).
 */
export function shortDayLabel(value: Date): string {
  const dd = String(value.getUTCDate()).padStart(2, "0");
  const mm = String(value.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}`;
}
