"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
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
} from "@/components/ui/dialog";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { useLocale } from "@/lib/i18n/locale-context";

/**
 * Modal de aceptación FORZADA de T&C (Fase N, D6): sin X, sin backdrop-close,
 * sin salida — el checkbox habilita el botón → `POST /api/user/terms/accept`
 * (idempotente, versión vigente) → `router.refresh()`: el jwt callback
 * recalcula el claim por request ⇒ al salir, los redirects de layouts
 * desaparecen y el usuario queda libre. El contenido se muestra dentro del
 * modal (scroll propio) para que "he leído" sea honesto.
 */
export function TermsAcceptanceModal({
  termsVersionId,
  versionNumber,
  content,
}: {
  termsVersionId: string;
  versionNumber: number;
  content: string;
}) {
  const t = getDictionary(useLocale()).terms;
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const [checked, setChecked] = useState(false);
  const [saving, setSaving] = useState(false);

  const accept = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/user/terms/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ termsVersionId }),
      });
      if (!res.ok) {
        toast.error(t.acceptError);
        return;
      }
      setOpen(false);
      router.refresh();
    } catch {
      toast.error(t.acceptError);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (next) setOpen(true); }}>
      {/* Fix Fase 2.1: tope de altura + scroll interno (los términos completos
          son de altura no acotada; sin tope el final era inalcanzable). */}
      <DialogContent showCloseButton={false} className="max-h-[85vh] flex flex-col max-w-2xl">
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
        <form onSubmit={accept} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t.acceptanceTitle}</DialogTitle>
            <DialogDescription>
              {t.version.replace("{number}", String(versionNumber))}
            </DialogDescription>
          </DialogHeader>
          <div
            className="max-h-[40vh] overflow-y-auto whitespace-pre-wrap rounded-md border border-border p-3 text-sm leading-6 text-muted-foreground"
            tabIndex={0}
            aria-label={t.title}
          >
            {content}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={checked}
              disabled={saving}
              onChange={(e) => setChecked(e.target.checked)}
              className="h-4 w-4"
            />
            {t.checkbox}
          </label>
          <DialogFooter>
            <Button type="submit" disabled={!checked || saving}>
              {saving && <RefreshCw className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
              {saving ? t.accepting : t.accept}
            </Button>
          </DialogFooter>
        </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
