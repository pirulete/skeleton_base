"use client"

import { useRouter } from "next/navigation"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

/**
 * Drill-down de `/admin/reports` (Fase 4): detalle de una barra en un
 * diálogo. El RSC solo renderiza este componente cuando la URL trae
 * `?detail=kind:value`; al cerrar se navega de vuelta **conservando el rango
 * de fechas** (el detail se limpia, el filtro queda).
 *
 * Usa el patrón de la Fase 2.1: raíz `flex flex-col max-h-[85vh]` + wrapper
 * interno con scroll (el X queda anclado fuera del scroller).
 */
export function ReportDetailDialog({
  title,
  description,
  columns,
  rows,
  from,
  to,
  truncated,
}: {
  title: string
  description: string
  columns: string[]
  rows: string[][]
  from: string | null
  to: string | null
  /** true cuando la consulta tocó el tope de 100 filas. */
  truncated: boolean
}) {
  const router = useRouter()

  function close() {
    const params = new URLSearchParams()
    if (from) params.set("from", from)
    if (to) params.set("to", to)
    const qs = params.toString()
    router.push(`/admin/reports${qs ? `?${qs}` : ""}`)
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) close() }}>
      <DialogContent className="max-h-[85vh] flex flex-col">
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>

          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground" role="status">
              Sin eventos para este criterio en el rango seleccionado.
            </p>
          ) : (
            <div className="rounded-md border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/50 text-left">
                    {columns.map((column) => (
                      <th key={column} className="px-3 py-2 font-medium">
                        {column}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, i) => (
                    <tr key={i} className="border-b border-border/50 last:border-0">
                      {row.map((cell, j) => (
                        <td key={j} className="max-w-[24rem] truncate px-3 py-2">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <p className="text-xs text-muted-foreground">
            {truncated
              ? `Se muestran las ${rows.length} filas más recientes de este criterio (tope 100).`
              : `${rows.length} fila(s).`}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  )
}
