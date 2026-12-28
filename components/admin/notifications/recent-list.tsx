"use client"

import * as React from "react"
import { toast } from "sonner"
import { RefreshCwIcon, Trash2Icon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import type { AdminNotificationRow } from "@/lib/db/queries/notifications"

/** Fecha local estable (sin Intl → sin mismatch server/client). */
function formatDateTime(value: string | Date): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "—"
  const dd = String(date.getDate()).padStart(2, "0")
  const mm = String(date.getMonth() + 1).padStart(2, "0")
  const hh = String(date.getHours()).padStart(2, "0")
  const mi = String(date.getMinutes()).padStart(2, "0")
  return `${dd}/${mm}/${date.getFullYear()} ${hh}:${mi}`
}

/**
 * Listado cross-user de notificaciones con retracto admin (fix Fase 2.7).
 * Refresco manual (sin polling) + borrado con confirmación.
 */
export function RecentNotifications({
  initial,
  initialTotal,
}: {
  initial: AdminNotificationRow[]
  initialTotal: number
}) {
  const [rows, setRows] = React.useState<AdminNotificationRow[]>(initial)
  const [total, setTotal] = React.useState(initialTotal)
  const [busy, setBusy] = React.useState(false)

  async function refresh() {
    setBusy(true)
    try {
      const res = await fetch("/api/admin/notifications/recent?limit=50")
      if (!res.ok) throw new Error("No se pudo actualizar la lista")
      const data = (await res.json()) as { notifications: AdminNotificationRow[]; total: number }
      setRows(data.notifications)
      setTotal(data.total)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo actualizar la lista")
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete(id: string) {
    try {
      const res = await fetch(`/api/admin/notifications/${id}`, { method: "DELETE" })
      const body = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) throw new Error(body.error ?? "No se pudo eliminar")
      setRows((current) => current.filter((row) => row.id !== id))
      setTotal((current) => Math.max(0, current - 1))
      toast.success("Notificación eliminada")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo eliminar")
    }
  }

  return (
    <section className="rounded-lg border border-border p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Notificaciones recientes</h2>
          <p className="text-sm text-muted-foreground">
            {total} en el inbox de todos los usuarios
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={refresh} disabled={busy}>
          <RefreshCwIcon
            className={`mr-2 h-4 w-4 ${busy ? "animate-spin" : ""}`}
            aria-hidden
          />
          Actualizar
        </Button>
      </div>

      {rows.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">
          Todavía no hay notificaciones — envía la primera con el formulario de arriba.
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-border">
          {rows.map((row) => (
            <li key={row.id} className="flex items-start justify-between gap-3 py-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-sm font-medium">{row.title}</p>
                  <Badge variant="outline">{row.category}</Badge>
                  <Badge variant={row.priority === "P1" ? "destructive" : "secondary"}>
                    {row.priority}
                  </Badge>
                  {row.read > 0 && (
                    <Badge variant="secondary">leída</Badge>
                  )}
                </div>
                {row.body && (
                  <p className="mt-1 truncate text-sm text-muted-foreground">{row.body}</p>
                )}
                <p className="mt-1 text-xs text-muted-foreground">
                  {row.userName ?? row.userEmail ?? "usuario borrado"} ·{" "}
                  {formatDateTime(row.createdAt)}
                </p>
              </div>

              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="outline" size="sm" aria-label="Eliminar notificación">
                    <Trash2Icon className="h-4 w-4" aria-hidden />
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>¿Eliminar esta notificación?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Se borrará del inbox de {row.userName ?? row.userEmail ?? "ese usuario"}. El
                      evento queda registrado en la auditoría.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancelar</AlertDialogCancel>
                    <AlertDialogAction onClick={() => handleDelete(row.id)}>
                      Eliminar
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
