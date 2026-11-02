"use client";

/**
 * Listado de evaluaciones admin: filtro por estado, paginación offset y
 * creación (selector de sujeto ACTIVE + rúbrica active, ambos pasados por el
 * server component). La selección navega a `?e={id}` (patrón galleries).
 * Estados: default / loading / error / empty.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { Plus, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { parseAdminError, useAdminFetch } from "@/hooks/use-admin-fetch";

export type EvaluationListItem = {
  id: string;
  subjectId: string;
  subjectName: string | null;
  rubricId: string;
  rubricTitle: string | null;
  status: "draft" | "published";
  version: number | null;
  totalScore: number | null;
  maxScore: number | null;
  updatedAt: string | Date;
};

export type Option = { id: string; name: string };

const PAGE_SIZE = 50;

export function EvaluationsTable({
  initialEvaluations,
  initialTotal,
  subjects,
  rubrics,
  selectedId,
}: {
  initialEvaluations: EvaluationListItem[];
  initialTotal: number;
  subjects: Option[];
  rubrics: Option[];
  selectedId?: string;
}) {
  const router = useRouter();
  const [status, setStatus] = useState<string>("all");
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState(false);
  const [subjectId, setSubjectId] = useState("");
  const [rubricId, setRubricId] = useState("");
  const [creating, setCreating] = useState(false);

  const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
  if (status !== "all") params.set("status", status);
  const { data, loading, error, reload } = useAdminFetch<{
    evaluations: EvaluationListItem[];
    total: number;
  }>(`/api/admin/evaluations?${params.toString()}`);

  const evaluations = data?.evaluations ?? initialEvaluations;
  const total = data?.total ?? initialTotal;

  const create = async () => {
    if (!subjectId || !rubricId) {
      toast.error("Selecciona un sujeto y una rúbrica");
      return;
    }
    setCreating(true);
    try {
      const res = await fetch("/api/admin/evaluations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subjectId, rubricId }),
      });
      if (!res.ok) throw new Error(await parseAdminError(res));
      const { evaluation } = (await res.json()) as { evaluation: { id: string } };
      toast.success("Evaluación creada (borrador)");
      setOpen(false);
      setSubjectId("");
      setRubricId("");
      router.push(`/admin/evaluations?e=${evaluation.id}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Error al crear");
    } finally {
      setCreating(false);
    }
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
              <SelectItem value="published">Publicada</SelectItem>
            </SelectContent>
          </Select>
          <p className="whitespace-nowrap text-sm text-muted-foreground">
            {total} evaluaciones
            {loading && <RefreshCw className="ml-2 inline h-3 w-3 animate-spin" aria-hidden />}
          </p>
        </div>

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button disabled={rubrics.length === 0 || subjects.length === 0}>
              <Plus className="mr-2 h-4 w-4" aria-hidden />
              Nueva evaluación
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Nueva evaluación</DialogTitle>
              <DialogDescription>
                Solo rúbricas activas y sujetos con email verificado (ACTIVE).
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="eval-subject">Sujeto</Label>
                <Select value={subjectId} onValueChange={setSubjectId}>
                  <SelectTrigger id="eval-subject" aria-label="Sujeto">
                    <SelectValue placeholder="Selecciona un sujeto" />
                  </SelectTrigger>
                  <SelectContent>
                    {subjects.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="eval-rubric">Rúbrica</Label>
                <Select value={rubricId} onValueChange={setRubricId}>
                  <SelectTrigger id="eval-rubric" aria-label="Rúbrica">
                    <SelectValue placeholder="Selecciona una rúbrica activa" />
                  </SelectTrigger>
                  <SelectContent>
                    {rubrics.map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {rubrics.length === 0 && (
                  <p className="text-xs text-destructive">
                    No hay rúbricas activas: activa una desde /admin/rubrics.
                  </p>
                )}
              </div>
              <Button type="button" disabled={creating} onClick={create}>
                {creating ? "Creando…" : "Crear evaluación"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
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
      ) : evaluations.length === 0 ? (
        <Card className="flex flex-col items-center justify-center gap-2 py-16 text-center">
          <p className="text-sm text-muted-foreground">
            {status === "all" ? "Sin evaluaciones todavía" : "Sin evaluaciones con ese estado"}
          </p>
          <p className="text-xs text-muted-foreground">
            Crea una para puntuar y publicar una versión.
          </p>
        </Card>
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Sujeto</TableHead>
                <TableHead>Rúbrica</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead>Versión</TableHead>
                <TableHead>Puntaje</TableHead>
                <TableHead>Actualizada</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {evaluations.map((evaluation) => (
                <TableRow
                  key={evaluation.id}
                  className={selectedId === evaluation.id ? "bg-muted/60" : ""}
                >
                  <TableCell>
                    <Link
                      href={`/admin/evaluations?e=${evaluation.id}`}
                      className="font-medium hover:underline"
                    >
                      {evaluation.subjectName ?? "—"}
                    </Link>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {evaluation.rubricTitle ?? "—"}
                  </TableCell>
                  <TableCell>
                    <Badge variant={evaluation.status === "published" ? "default" : "secondary"}>
                      {evaluation.status === "published" ? "Publicada" : "Borrador"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {evaluation.version ? `v${evaluation.version}` : "—"}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {evaluation.totalScore ?? "—"}/{evaluation.maxScore ?? "—"}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {new Date(evaluation.updatedAt).toLocaleDateString()}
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
    </div>
  );
}
