/**
 * Helpers de fecha/hora genéricos con timezone configurable.
 *
 * Las fechas de negocio se guardan como strings sin timezone
 * (YYYY-MM-DD + HH:MM) y representan SIEMPRE la hora local de la
 * aplicación, configurada vía `APP_TIMEZONE` (default: UTC).
 *
 * El servidor (Vercel, Node, CI) corre en UTC por defecto, por lo que
 * `new Date(y, m, d, hh, mm)` con la TZ del proceso interpreta mal el
 * wall-clock local (desplazamiento de horas), rompiendo cutoffs de
 * reserva, cancelación, etc.
 *
 * Estos helpers interpretan la fecha/hora como wall-clock local de forma
 * explícita e independiente de la TZ del proceso, usando
 * `Intl.DateTimeFormat` con la timezone configurada (maneja DST
 * automáticamente).
 *
 * Configuración: setear `APP_TIMEZONE` en `.env` (ej: "America/Santiago",
 * "Europe/Madrid", "Asia/Tokyo"). Default: "UTC".
 */

const LOCAL_TIMEZONE = process.env.APP_TIMEZONE || 'UTC'

interface LocalParts {
  y: number
  m: number
  d: number
  hh: number
  mm: number
}

const LOCAL_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: LOCAL_TIMEZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

function localParts(date: Date): LocalParts {
  const parts = Object.fromEntries(
    LOCAL_FORMATTER.formatToParts(date).map((p) => [p.type, p.value])
  )
  return {
    y: Number(parts.year),
    m: Number(parts.month),
    d: Number(parts.day),
    hh: Number(parts.hour),
    mm: Number(parts.minute),
  }
}

/** Offset en ms de la timezone local respecto a UTC en el instante dado (negativo: local va atrás). */
function localOffsetMs(at: Date): number {
  const p = localParts(at)
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, 0, 0)
  return asUtc - at.getTime()
}

/**
 * Convierte un wall-clock local (YYYY, MM, DD, HH, MM) al instante absoluto.
 * Dos pasadas de refinamiento del offset para converger en transiciones de DST.
 */
function localToUtcMs(y: number, mo: number, d: number, hh: number, mm: number): number {
  const asIfUtc = Date.UTC(y, mo - 1, d, hh, mm, 0, 0)
  let inst = asIfUtc
  for (let i = 0; i < 2; i++) {
    inst = asIfUtc - localOffsetMs(new Date(inst))
  }
  return inst
}

/**
 * Crea un Date en el instante absoluto del inicio del día (00:00) en la
 * timezone local a partir de una fecha YYYY-MM-DD.
 */
export function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(localToUtcMs(y, m, d, 0, 0))
}

/**
 * Crea un Date en el instante absoluto de la fecha+horario indicados,
 * interpretados como wall-clock local (dateStr YYYY-MM-DD, timeStr HH:MM).
 */
export function parseLocalDateTime(dateStr: string, timeStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number)
  const [hh, mm] = timeStr.split(':').map(Number)
  return new Date(localToUtcMs(y, m, d, hh, mm))
}

/** Date del inicio de HOY (00:00) en la timezone local. */
export function todayInLocal(): Date {
  const now = new Date()
  const p = localParts(now)
  return new Date(localToUtcMs(p.y, p.m, p.d, 0, 0))
}

/** Fecha de HOY en la timezone local como string YYYY-MM-DD. */
export function todayInLocalStr(): string {
  const p = localParts(new Date())
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`
}

/**
 * Día de la semana ISO (1 = lunes ... 7 = domingo) de una fecha YYYY-MM-DD.
 * Función pura sobre el string (parse UTC, independiente de la TZ del proceso
 * y de APP_TIMEZONE), equivalente al `dayOfWeek` de Temporal.PlainDate.
 */
export function getIsoDayOfWeek(dateStr: string): number {
  const dow = new Date(dateStr + 'T00:00:00Z').getUTCDay() // 0=domingo..6=sábado
  return dow === 0 ? 7 : dow
}
