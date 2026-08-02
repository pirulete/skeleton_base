/**
 * Crea un Date en la timezone local del servidor (Chile UTC-3/UTC-4)
 * a partir de una fecha YYYY-MM-DD y opcionalmente un timeSlot HH:MM.
 *
 * Usar este helper en vez de `new Date(dateStr + 'T00:00:00')` que parsea
 * como UTC y produce offsets incorrectos para Chile.
 */
export function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(y, m - 1, d, 0, 0, 0, 0)
}

export function parseLocalDateTime(dateStr: string, timeStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number)
  const [hh, mm] = timeStr.split(':').map(Number)
  return new Date(y, m - 1, d, hh, mm, 0, 0)
}
