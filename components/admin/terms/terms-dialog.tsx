"use client";

import { useState } from "react";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { createTermSchema, updateTermSchema } from "@/lib/validations/terms";
import type { TermsVersionRow } from "./terms-table";

/**
 * Dialog create/edit de una versión de T&C (Fase N, F4). Sin tiptap (D10):
 * `<Textarea>` markdown/plain. Sin props ⇒ create (POST); con `version` ⇒
 * edit de BORADOR (PATCH — el server responde 409 si ya está publicada).
 */
export function TermsDialog({
  version,
  onSaved,
}: {
  version?: TermsVersionRow;
  onSaved: () => void;
}) {
  const isEdit = Boolean(version);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(version?.title ?? "");
  const [summary, setSummary] = useState(version?.summary ?? "");
  const [content, setContent] = useState(version?.content ?? "");
  const [isBlocking, setIsBlocking] = useState(version?.isBlocking !== 0);
  const [saving, setSaving] = useState(false);

  const openChange = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setTitle(version?.title ?? "");
      setSummary(version?.summary ?? "");
      setContent(version?.content ?? "");
      setIsBlocking(version?.isBlocking !== 0);
      setSaving(false);
    }
  };

  const save = async () => {
    const blockingValue = isBlocking ? 1 : 0;
    const parsed = isEdit
      ? updateTermSchema.safeParse({
          title: title || undefined,
          summary: summary || undefined,
          content: content || undefined,
          isBlocking: blockingValue,
        })
      : createTermSchema.safeParse({ title, summary: summary || undefined, content, isBlocking: blockingValue });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Datos inválidos");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(isEdit ? `/api/admin/terms/${version!.id}` : "/api/admin/terms", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        if (res.status === 409 && body?.code === "ALREADY_PUBLISHED") {
          toast.error("La versión ya está publicada y no puede editarse");
          return;
        }
        toast.error(body?.error ?? `Error ${res.status}`);
        return;
      }
      toast.success(isEdit ? "Borrador actualizado" : "Borrador creado");
      setOpen(false);
      onSaved();
    } catch {
      toast.error("Error de red");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={openChange}>
      <DialogTrigger asChild>
        <Button size="sm" variant={isEdit ? "outline" : "default"}>
          {isEdit ? "Editar" : "Nueva versión"}
        </Button>
      </DialogTrigger>
      {/* Fix Fase 2.1: tope de altura + scroll interno (el texto completo del
          borrador es de altura no acotada). */}
      <DialogContent className="max-h-[85vh] flex flex-col max-w-2xl">
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? `Editar borrador v${version?.versionNumber}` : "Nueva versión (borrador)"}
          </DialogTitle>
          <DialogDescription>
            Se crea como borrador: publícala cuando esté lista para que los usuarios deban aceptarla.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor={isEdit ? "term-edit-title" : "term-title"}>Título</Label>
          <Input
            id={isEdit ? "term-edit-title" : "term-title"}
            value={title}
            disabled={saving}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={isEdit ? "term-edit-summary" : "term-summary"}>Resumen (opcional)</Label>
          <Input
            id={isEdit ? "term-edit-summary" : "term-summary"}
            value={summary}
            disabled={saving}
            onChange={(e) => setSummary(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={isEdit ? "term-edit-content" : "term-content"}>Contenido</Label>
          <Textarea
            id={isEdit ? "term-edit-content" : "term-content"}
            value={content}
            rows={10}
            disabled={saving}
            placeholder="Markdown o texto plano (se renderiza con whitespace-pre-wrap)"
            onChange={(e) => setContent(e.target.value)}
          />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <Switch
            checked={isBlocking}
            disabled={saving}
            onCheckedChange={setIsBlocking}
            aria-label="Bloqueante"
          />
          Bloqueante: los usuarios deben aceptarla para acceder al área privada
        </label>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving && <RefreshCw className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
            Guardar
          </Button>
        </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
