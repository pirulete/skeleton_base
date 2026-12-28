"use client"

import * as React from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

const CATEGORIES = ["system", "account", "billing", "marketing", "social", "custom"] as const
const PRIORITIES = ["P1", "P2", "P3"] as const

type BroadcastResult = {
  mode: "targets" | "subscribers"
  recipients: number
  created: number
  pushSent: number
  pushFailed: number
  unmatched?: number
}

/**
 * Form de envío manual de notificaciones (fix Fase 2.7).
 * Tres modos: suscriptores (push masivo), emails o ids — el server resuelve
 * los destinatarios y jamás convierte un email tipeado en broadcast masivo.
 */
export function BroadcastForm() {
  const [title, setTitle] = React.useState("")
  const [body, setBody] = React.useState("")
  const [category, setCategory] = React.useState<string>("custom")
  const [priority, setPriority] = React.useState<string>("P2")
  const [mode, setMode] = React.useState<"subscribers" | "targets">("subscribers")
  const [targets, setTargets] = React.useState("")
  const [busy, setBusy] = React.useState(false)

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!title.trim()) {
      toast.error("El título es requerido")
      return
    }

    const payload: Record<string, unknown> = {
      title: title.trim(),
      category,
      priority,
    }
    if (body.trim()) payload.body = body.trim()

    if (mode === "subscribers") {
      payload.scope = "subscribers"
    } else {
      const emails = targets
        .split(/[\s,;]+/)
        .map((value) => value.trim())
        .filter(Boolean)
      if (!emails.length) {
        toast.error("Indica al menos un email o id de usuario")
        return
      }
      const uuids = emails.filter((value) =>
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
      )
      const others = emails.filter((value) => !uuids.includes(value))
      if (uuids.length) payload.targetUserIds = uuids
      if (others.length) payload.targetEmails = others
    }

    setBusy(true)
    try {
      const res = await fetch("/api/admin/notifications/broadcast", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
      const data = (await res.json().catch(() => ({}))) as BroadcastResult & { error?: string }
      if (!res.ok) throw new Error(data.error ?? "No se pudo enviar")

      toast.success(
        data.mode === "subscribers"
          ? `Broadcast enviado: ${data.pushSent} push${data.pushFailed ? `, ${data.pushFailed} fallidos` : ""}`
          : `${data.created} notificación(es) creada(s), ${data.pushSent} push enviados${
              data.unmatched ? `, ${data.unmatched} email(s) sin usuario` : ""
            }`
      )
      setTitle("")
      setBody("")
      setTargets("")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo enviar")
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="rounded-lg border border-border p-6" noValidate>
      <h2 className="text-lg font-semibold">Enviar notificación</h2>
      <p className="mb-4 text-sm text-muted-foreground">
        Inbox para destinatarios puntuales; push masivo para todos los suscriptores.
      </p>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="broadcast-title">Título</Label>
          <Input
            id="broadcast-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={255}
            required
          />
        </div>

        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="broadcast-body">Mensaje</Label>
          <Textarea
            id="broadcast-body"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={1000}
            rows={3}
          />
        </div>

        <div className="space-y-1.5">
          <Label>Categoría</Label>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger aria-label="Categoría">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CATEGORIES.map((value) => (
                <SelectItem key={value} value={value}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label>Prioridad</Label>
          <Select value={priority} onValueChange={setPriority}>
            <SelectTrigger aria-label="Prioridad">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PRIORITIES.map((value) => (
                <SelectItem key={value} value={value}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5 sm:col-span-2">
          <Label>Destinatarios</Label>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant={mode === "subscribers" ? "default" : "outline"}
              onClick={() => setMode("subscribers")}
              aria-pressed={mode === "subscribers"}
            >
              Todos los suscriptores (solo push)
            </Button>
            <Button
              type="button"
              size="sm"
              variant={mode === "targets" ? "default" : "outline"}
              onClick={() => setMode("targets")}
              aria-pressed={mode === "targets"}
            >
              Emails o ids (inbox + push)
            </Button>
          </div>
        </div>

        {mode === "targets" && (
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="broadcast-targets">Destinatarios (separados por coma o salto de línea)</Label>
            <Textarea
              id="broadcast-targets"
              value={targets}
              onChange={(e) => setTargets(e.target.value)}
              placeholder="ana@ejemplo.com, b4f0c1d2-…"
              rows={2}
            />
          </div>
        )}
      </div>

      <div className="mt-4 flex items-center gap-3">
        <Button type="submit" disabled={busy}>
          {busy ? "Enviando…" : "Enviar notificación"}
        </Button>
      </div>
    </form>
  )
}
