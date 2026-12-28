"use client"

import * as React from "react"
import { DownloadIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

/**
 * Botón de exportación CSV de listados admin (fix Fase 2.4).
 * El trabajo real lo hace el callback `onExport` (que pagina el listado y
 * llama a `downloadCsv`); este componente solo maneja los estados
 * busy/error para que cada tabla no repita esa lógica.
 */
export function CsvExportButton({
  onExport,
  label = "Exportar CSV",
  className,
}: {
  onExport: () => Promise<unknown>
  label?: string
  className?: string
}) {
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  async function handleClick() {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await onExport()
    } catch {
      setError("No se pudo exportar el CSV")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex items-center gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={handleClick}
        disabled={busy}
        aria-busy={busy}
        className={cn(className)}
      >
        <DownloadIcon className="mr-2 h-4 w-4" aria-hidden />
        {busy ? "Exportando…" : label}
      </Button>
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
