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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { parseAdminError } from "@/hooks/use-admin-fetch";
import type { ContactMessage } from "@/lib/db/schema";

const STATUS_OPTIONS: Array<{ value: ContactMessage["status"]; label: string }> = [
  { value: "new", label: "Nuevo" },
  { value: "contacted", label: "Contactado" },
  { value: "closed", label: "Cerrado" },
];

/** Modal de detalle + triage: mensaje completo, status y notas → PATCH. */
export function ContactDetailDialog({
  contact,
  onSaved,
}: {
  contact: ContactMessage;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<ContactMessage["status"]>(contact.status);
  const [notes, setNotes] = useState(contact.notes ?? "");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/contacts/${contact.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, notes: notes.trim() === "" ? null : notes }),
      });
      if (!res.ok) throw new Error(await parseAdminError(res));
      toast.success("Contacto actualizado");
      onSaved();
      setOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Error al guardar");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setStatus(contact.status);
          setNotes(contact.notes ?? "");
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Ver
        </Button>
      </DialogTrigger>
      {/* Fix Fase 2.1: tope de altura + scroll interno (mensaje/notas del
          contacto son de altura no acotada). */}
      <DialogContent className="max-h-[85vh] flex flex-col">
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{contact.name}</DialogTitle>
          <DialogDescription>
            <a className="underline underline-offset-4" href={`mailto:${contact.email}`}>
              {contact.email}
            </a>
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-md border bg-muted/50 p-3 text-sm whitespace-pre-wrap">
          {contact.message}
        </div>

        <div className="space-y-1.5">
          <label htmlFor={`triage-status-${contact.id}`} className="text-sm font-medium">
            Estado
          </label>
          <Select
            value={status}
            onValueChange={(value) => setStatus(value as ContactMessage["status"])}
          >
            <SelectTrigger id={`triage-status-${contact.id}`} aria-label="Estado" disabled={saving}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUS_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor={`triage-notes-${contact.id}`} className="text-sm font-medium">
            Notas internas
          </label>
          <Textarea
            id={`triage-notes-${contact.id}`}
            value={notes}
            maxLength={2000}
            placeholder="Opcional (máx. 2000 caracteres)"
            disabled={saving}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving && <RefreshCw className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
            Guardar cambios
          </Button>
        </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
