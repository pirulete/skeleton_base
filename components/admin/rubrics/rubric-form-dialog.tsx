"use client";

/**
 * Diálogo de creación/edición de rúbricas: título + matriz de criterios con
 * exactamente 4 descriptors (escala fija 4..1, ND-5). El padre lo monta solo
 * cuando está abierto → el estado nace limpio; en modo edición se hidrata desde
 * GET /api/admin/rubrics/[id]. Validación client con `rubricCreateSchema`
 * (mismo Zod que el server) y 409 RUBRIC_LOCKED mostrado tal cual.
 */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { rubricCreateSchema } from "@/lib/validations/rubric";
import { parseAdminError } from "@/hooks/use-admin-fetch";

const LEVEL_NAMES = ["Excelente", "Bueno", "Aceptable", "En desarrollo"];

type CriterionDraft = { name: string; descriptors: string[] };

type RubricDetailBody = {
  rubric: { id: string; title: string };
  levels: Array<{ id: string; name: string; sortOrder: number }>;
  criteria: Array<{ id: string; name: string; sortOrder: number }>;
  descriptors: Array<{ criteriaId: string; levelId: string; text: string }>;
};

const emptyCriterion = (): CriterionDraft => ({ name: "", descriptors: ["", "", "", ""] });

export function RubricFormDialog({
  open,
  onOpenChange,
  editId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  editId?: string | null;
  onSaved: () => void;
}) {
  const isEdit = Boolean(editId);
  const [title, setTitle] = useState("");
  const [criteria, setCriteria] = useState<CriterionDraft[]>([emptyCriterion()]);
  const [loadingDetail, setLoadingDetail] = useState(isEdit);
  const [saving, setSaving] = useState(false);

  // Hidratación en modo edición (setState solo en callbacks async, patrón
  // use-admin-fetch): criterios + descriptors alineados por sortOrder.
  useEffect(() => {
    if (!editId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/admin/rubrics/${editId}`, { cache: "no-store" });
        if (!res.ok) throw new Error(await parseAdminError(res));
        const body = (await res.json()) as RubricDetailBody;
        if (cancelled) return;
        const levelOrder = [...body.levels].sort((a, b) => a.sortOrder - b.sortOrder);
        const byCriteria = new Map<string, string[]>();
        for (const d of body.descriptors) {
          const idx = levelOrder.findIndex((l) => l.id === d.levelId);
          if (idx < 0) continue;
          const list = byCriteria.get(d.criteriaId) ?? ["", "", "", ""];
          list[idx] = d.text;
          byCriteria.set(d.criteriaId, list);
        }
        setTitle(body.rubric.title);
        setCriteria(
          [...body.criteria]
            .sort((a, b) => a.sortOrder - b.sortOrder)
            .map((c) => ({ name: c.name, descriptors: byCriteria.get(c.id) ?? ["", "", "", ""] }))
        );
      } catch (error) {
        if (!cancelled) toast.error(error instanceof Error ? error.message : "Error al cargar la rúbrica");
      } finally {
        if (!cancelled) setLoadingDetail(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [editId]);

  const updateCriterion = (index: number, patch: Partial<CriterionDraft>) => {
    setCriteria((list) => list.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  };

  const updateDescriptor = (index: number, slot: number, value: string) => {
    setCriteria((list) =>
      list.map((c, i) =>
        i === index ? { ...c, descriptors: c.descriptors.map((d, j) => (j === slot ? value : d)) } : c
      )
    );
  };

  const save = async () => {
    const parsed = rubricCreateSchema.safeParse({ title, criteria });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Datos inválidos");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(isEdit ? `/api/admin/rubrics/${editId}` : "/api/admin/rubrics", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      if (!res.ok) throw new Error(await parseAdminError(res));
      toast.success(isEdit ? "Rúbrica actualizada" : "Rúbrica creada");
      onSaved();
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Error al guardar");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Fix Fase 2.1: la raíz NO scrollea (el X se ancla a ella); el scroll
          vive en el wrapper interno con tope de altura. */}
      <DialogContent className="max-h-[85vh] flex flex-col sm:max-w-2xl">
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Editar rúbrica" : "Nueva rúbrica"}</DialogTitle>
          <DialogDescription>
            Cada criterio necesita exactamente 4 descriptors (Excelente 4 → En desarrollo 1).
          </DialogDescription>
        </DialogHeader>

        {loadingDetail ? (
          <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground" aria-busy="true">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Cargando rúbrica…
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="rubric-title">Título</Label>
              <Input
                id="rubric-title"
                maxLength={200}
                value={title}
                disabled={saving}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Rúbrica de comunicación"
              />
            </div>

            {criteria.map((criterion, i) => (
              <div key={i} className="space-y-2 rounded-md border p-3">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor={`criterion-${i}`}>Criterio {i + 1}</Label>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    disabled={criteria.length === 1 || saving}
                    aria-label={`Quitar criterio ${i + 1}`}
                    onClick={() => setCriteria((list) => list.filter((_, j) => j !== i))}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden />
                  </Button>
                </div>
                <Input
                  id={`criterion-${i}`}
                  maxLength={200}
                  value={criterion.name}
                  disabled={saving}
                  placeholder="Nombre del criterio"
                  onChange={(e) => updateCriterion(i, { name: e.target.value })}
                />
                <div className="grid gap-2 sm:grid-cols-2">
                  {LEVEL_NAMES.map((level, slot) => (
                    <div key={level} className="space-y-1">
                      <Label className="text-xs text-muted-foreground" htmlFor={`descriptor-${i}-${slot}`}>
                        {level}
                      </Label>
                      <Input
                        id={`descriptor-${i}-${slot}`}
                        maxLength={1000}
                        value={criterion.descriptors[slot]}
                        disabled={saving}
                        placeholder={`Descriptor para ${level}`}
                        onChange={(e) => updateDescriptor(i, slot, e.target.value)}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ))}

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={criteria.length >= 50 || saving}
              onClick={() => setCriteria((list) => [...list, emptyCriterion()])}
            >
              <Plus className="mr-2 h-4 w-4" aria-hidden /> Agregar criterio
            </Button>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button type="button" disabled={saving || loadingDetail} onClick={save}>
                {saving ? "Guardando…" : isEdit ? "Guardar cambios" : "Crear rúbrica"}
              </Button>
            </div>
          </div>
        )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
