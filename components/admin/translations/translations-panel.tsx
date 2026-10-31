"use client";

import { useState } from "react";
import { toast } from "sonner";
import { RefreshCw, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
} from "@/components/ui/alert-dialog";
import { parseAdminError, useAdminFetch } from "@/hooks/use-admin-fetch";
import type { EntityType } from "@/lib/i18n/entity-fields";

type DetailResponse = {
  source: Array<{ field: string; value: string }>;
  translations: Array<{ field: string; value: unknown }>;
};

/**
 * Filas de edición: source ES (solo lectura) + input EN por campo.
 * El borrador local (`draft`) solo guarda lo que el usuario tocó; lo no-editado
 * cae al valor del servidor. Guardar envía SOLO las filas sucias en un bulk PUT
 * (1 evento de auditoría); vacío = sin cambios (borrar usa el botón Eliminar).
 */
export function TranslationsPanel({
  entityType,
  entityId,
}: {
  entityType: EntityType;
  entityId: string;
}) {
  const { data, loading, error, reload } = useAdminFetch<DetailResponse>(
    `/api/admin/translations?entityType=${entityType}&entityId=${entityId}&locale=en`,
  );
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [busyField, setBusyField] = useState<string | null>(null);

  const saved = (field: string): string => {
    const row = data?.translations.find((t) => t.field === field);
    return typeof row?.value === "string" ? row.value : "";
  };
  const valueOf = (field: string): string => draft[field] ?? saved(field);
  const isDirty = (field: string): boolean => draft[field] !== undefined && draft[field] !== saved(field);

  const save = async () => {
    if (!data) return;
    const rows = data.source
      .filter((source) => isDirty(source.field) && valueOf(source.field) !== "")
      .map((source) => ({ field: source.field, value: valueOf(source.field) }));
    if (rows.length === 0) {
      toast.error("Sin cambios para guardar");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/admin/translations", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entityType, entityId, locale: "en", rows }),
      });
      if (!res.ok) throw new Error(await parseAdminError(res));
      const { saved: count } = (await res.json()) as { saved: number };
      toast.success(`${count} traducción${count === 1 ? "" : "es"} guardada${count === 1 ? "" : "s"}`);
      setDraft({});
      reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error al guardar");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (field: string) => {
    setBusyField(field);
    try {
      const params = new URLSearchParams({ entityType, entityId, field, locale: "en" });
      const res = await fetch(`/api/admin/translations?${params.toString()}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error(await parseAdminError(res));
      toast.success("Traducción eliminada");
      setDraft((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
      reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error al eliminar");
    } finally {
      setBusyField(null);
    }
  };

  if (error) {
    return (
      <Card className="flex flex-col items-center justify-center gap-3 py-16 text-center">
        <p className="text-sm text-destructive">{error}</p>
        <Button variant="outline" size="sm" onClick={reload}>
          Reintentar
        </Button>
      </Card>
    );
  }

  if (loading && !data) {
    return <Card className="animate-pulse"><div className="h-40 bg-muted" /></Card>;
  }

  if (!data || data.source.length === 0) {
    return (
      <Card className="flex flex-col items-center justify-center gap-2 py-16 text-center">
        <p className="text-sm text-muted-foreground">Sin campos traducibles</p>
        <p className="text-xs text-muted-foreground">Esta entidad no expone campos de texto.</p>
      </Card>
    );
  }

  return (
    <Card className="space-y-4 p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Campos</h2>
          <p className="text-xs text-muted-foreground">
            Deja el campo vacío y usa «Eliminar» para quitar una traducción.
          </p>
        </div>
        <Button size="sm" onClick={save} disabled={saving}>
          {saving ? (
            <RefreshCw className="mr-2 h-3.5 w-3.5 animate-spin" aria-hidden />
          ) : (
            <Save className="mr-2 h-3.5 w-3.5" aria-hidden />
          )}
          Guardar traducciones
        </Button>
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Campo</TableHead>
            <TableHead>ES (fuente)</TableHead>
            <TableHead>EN</TableHead>
            <TableHead>
              <span className="sr-only">Acciones</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.source.map((source) => {
            const translated = saved(source.field) !== "";
            return (
              <TableRow key={source.field}>
                <TableCell className="font-mono text-xs">{source.field}</TableCell>
                <TableCell className="max-w-xs text-muted-foreground">
                  <span className="line-clamp-2 break-words">{source.value}</span>
                </TableCell>
                <TableCell>
                  <Input
                    aria-label={`Traducción EN de ${source.field}`}
                    value={valueOf(source.field)}
                    disabled={saving || busyField === source.field}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, [source.field]: e.target.value }))
                    }
                  />
                </TableCell>
                <TableCell className="text-right">
                  {translated && (
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          size="icon"
                          variant="destructive"
                          className="h-7 w-7"
                          disabled={busyField === source.field}
                          aria-label={`Eliminar traducción de ${source.field}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>¿Eliminar traducción?</AlertDialogTitle>
                          <AlertDialogDescription>
                            «{source.field}» volverá a mostrar el texto ES. Esta acción no se
                            puede deshacer.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancelar</AlertDialogCancel>
                          <AlertDialogAction onClick={() => remove(source.field)}>
                            Eliminar
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Card>
  );
}
