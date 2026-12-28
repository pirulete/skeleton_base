import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function escapeCsvField(value: string | number): string {
  const str = String(value)
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

/** Formatea bytes a KB/MB legibles (ej: 342 KB, 1.2 MB). */
export function formatDocumentBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function downloadCsv(content: string, filename: string): void {
  const bom = '\uFEFF'
  const csvContent = bom + content
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export function buildCsv(headers: string[], rows: string[][]): string {
  const allRows = [headers, ...rows]
  return allRows.map(row => row.map(cell => escapeCsvField(cell)).join(',')).join('\n')
}

/**
 * Exporta un listado PAGINADO completo a CSV (fix Fase 2.4).
 *
 * Recorre todas las páginas con `fetchPage(offset)` (que devuelve las filas de
 * esa página y el total del listado filtrado) y descarga un único archivo con
 * BOM. Devuelve la cantidad de filas exportadas para el mensaje de éxito.
 * Corta de forma segura si una página viene vacía o si ya se llegó al total.
 */
export async function downloadCsvPaged<T>(
  filename: string,
  headers: string[],
  toRow: (item: T) => string[],
  fetchPage: (offset: number) => Promise<{ items: T[]; total: number }>,
  pageSize = 100
): Promise<number> {
  const all: T[] = []
  for (let offset = 0; ; offset += pageSize) {
    const { items, total } = await fetchPage(offset)
    all.push(...items)
    if (items.length === 0 || all.length >= total) break
  }
  downloadCsv(buildCsv(headers, all.map(toRow)), filename)
  return all.length
}
