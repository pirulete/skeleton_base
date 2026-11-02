"use client";

/**
 * Listado de rúbricas admin: filtro por estado, paginación offset, creación y
 * edición (título + matriz) con Zod client, y activar/archivar (ND-15: sin
 * máquina de estados). La selección navega a `?r={id}` (server component dueño
 * del estado, patrón galleries). Estados: default / loading / error / empty.
 */
import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Pencil, Plus, RefreshCw, ShieldCheck, Archive } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { RubricFormDialog } from "./rubric-form-dialog";
import { parseAdminError, useAdminFetch } from "@/hooks/use-admin-fetch";

export type RubricListItem = {
  id: string;
  title: string;
  status: "draft" | "active" | "archived";
  criteriaCount: number;
  levelCount: number;
  createdAt: string | Date;
  updatedAt: string | Date;
};

const PAGE_SIZE = 50;

const STATUS_LABEL: Record<RubricListItem["status"], string> = {
  draft: "Borrador",
  active: "Activa",
  archived: "Archivada",
};

export function RubricList({
  initialRubrics,
  initialTotal,
  selectedId,
}: {
  initialRubrics: RubricListItem[];
  initialTotal: number;
  selectedId?: string;
}) {
  const [status, setStatus] = useState<string>("all");
  const [offset, setOffset] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);

  const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
  if (status !== "all") params.set("status", status);
  const { data, loading, error, reload } = useAdminFetch<{
    rubrics: RubricListItem[];
    total: number;
  }>(`/api/admin/rubrics?${params.toString()}`);

  const rubrics = data?.rubrics ?? initialRubrics;
  const total = data?.total ?? initialTotal;

  const changeStatus = async (rubric: RubricListItem, next: "active" | "archived") => {
    setBusyId(rubric.id);
    try {
      const res = await fetch(`/api/admin/rubrics/${rubric.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: next }),
      });
      if (!res.ok) throw new Error(await parseAdminError(res));
      toast.success(next === "active" ? "Rúbrica activada" : "Rúbrica archivada");
      reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Error al cambiar el estado");
    } finally {
      setBusyId(null);
    }
  };

  const openCreate = () => {
    setEditId(null);
    setFormOpen(true);
  };

  const openEdit = (rubric: RubricListItem) => {
    setEditId(rubric.id);
    setFormOpen(true);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Select
            value={status}
            onValueChange={(next) => {
              setOffset(0);
              setStatus(next);
            }}
          >
            <SelectTrigger className="w-44" aria-label="Filtrar por estado">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos los estados</SelectItem>
              <SelectItem value="draft">Borrador</SelectItem>
              <SelectItem value="active">Activa</SelectItem>
              <SelectItem value="archived">Archivada</SelectItem>
            </SelectContent>
          </Select>
          <p className="whitespace-nowrap text-sm text-muted-foreground">
            {total} rúbricas
            {loading && <RefreshCw className="ml-2 inline h-3 w-3 animate-spin" aria-hidden />}
          </p>
        </div>

        <Button onClick={openCreate}>
          <Plus className="mr-2 h-4 w-4" aria-hidden />
          Nueva rúbrica
        </Button>
      </div>

      {error ? (
        <Card className="flex flex-col items-center justify-center gap-3 py-16 text-center">
          <p className="text-sm text-destructive">{error}</p>
          <Button variant="outline" size="sm" onClick={reload}>
            Reintentar
          </Button>
        </Card>
      ) : loading && !data ? (
        <Card className="animate-pulse">
          <div className="h-40 bg-muted" />
        </Card>
      ) : rubrics.length === 0 ? (
        <Card className="flex flex-col items-center justify-center gap-2 py-16 text-center">
          <p className="text-sm text-muted-foreground">
            {status === "all" ? "Sin rúbricas todavía" : "Sin rúbricas con ese estado"}
          </p>
          {status === "all" && (
            <p className="text-xs text-muted-foreground">
              Crea la primera para empezar a evaluar.
            </p>
          )}
        </Card>
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Título</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead>Criterios</TableHead>
                <TableHead>Niveles</TableHead>
                <TableHead>Actualizada</TableHead>
                <TableHead>
                  <span className="sr-only">Acciones</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rubrics.map((rubric) => (
                <TableRow key={rubric.id} className={selectedId === rubric.id ? "bg-muted/60" : ""}>
                  <TableCell>
                    <Link
                      href={`/admin/rubrics?r=${rubric.id}`}
                      className="font-medium hover:underline"
                    >
                      {rubric.title}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <Badge variant={rubric.status === "active" ? "default" : "secondary"}>
                      {STATUS_LABEL[rubric.status]}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{rubric.criteriaCount}</TableCell>
                  <TableCell className="text-muted-foreground">{rubric.levelCount}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {new Date(rubric.updatedAt).toLocaleDateString()}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7"
                        aria-label={`Editar ${rubric.title}`}
                        onClick={() => openEdit(rubric)}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden />
                      </Button>
                      {rubric.status === "active" ? (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          disabled={busyId === rubric.id}
                          aria-label={`Archivar ${rubric.title}`}
                          onClick={() => changeStatus(rubric, "archived")}
                        >
                          <Archive className="h-3.5 w-3.5" aria-hidden />
                        </Button>
                      ) : (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          disabled={busyId === rubric.id}
                          aria-label={`Activar ${rubric.title}`}
                          onClick={() => changeStatus(rubric, "active")}
                        >
                          <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      {total > PAGE_SIZE && (
        <div className="flex items-center justify-between">
          <Button
            variant="outline"
            size="sm"
            disabled={offset === 0 || loading}
            onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
          >
            Anterior
          </Button>
          <p className="text-sm text-muted-foreground">
            {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} de {total}
          </p>
          <Button
            variant="outline"
            size="sm"
            disabled={offset + PAGE_SIZE >= total || loading}
            onClick={() => setOffset(offset + PAGE_SIZE)}
          >
            Siguiente
          </Button>
        </div>
      )}

      {formOpen && (
        <RubricFormDialog
          key={editId ?? "new"}
          open={formOpen}
          onOpenChange={setFormOpen}
          editId={editId}
          onSaved={reload}
        />
      )}
    </div>
  );
}
