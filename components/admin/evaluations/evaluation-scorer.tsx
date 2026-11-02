"use client";

/**
 * Panel de puntuación de una evaluación (se monta con `key={id}`, A12).
 * Draft → formulario en vivo (total con `computeTotalScore`, cobertura del
 * sujeto, guardar con PATCH, publicar con feedback de versión/warnings) ·
 * publicada → vista read-only + botón PDF + serie histórica.
 */
import { useState } from "react";
import { toast } from "sonner";
import { FileText, Save, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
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
import { computeMaxScore, computeTotalScore } from "@/lib/rubric/score";
import { parseAdminError, useAdminFetch } from "@/hooks/use-admin-fetch";
import { SeriesPanel } from "./series-panel";

const UNSET = "none";

type EvaluationDetail = {
  evaluation: {
    id: string;
    subjectId: string;
    rubricId: string;
    status: "draft" | "published";
    version: number | null;
    totalScore: number | null;
    maxScore: number | null;
    globalComment: string | null;
  };
  scores: Array<{
    criteriaId: string;
    criterionName: string;
    levelId: string;
    levelName: string;
    score: number;
    comment: string | null;
  }>;
};

type RubricDetail = {
  rubric: { id: string; title: string };
  levels: Array<{ id: string; name: string; score: number; sortOrder: number }>;
  criteria: Array<{ id: string; name: string; sortOrder: number }>;
};

type Coverage = { total: number; covered: number; percentage: number; alreadyEvaluated?: boolean };

type Row = { levelId: string; comment: string };

export function EvaluationScorer({ evaluationId }: { evaluationId: string }) {
  const { data: detail, loading, error, reload } = useAdminFetch<EvaluationDetail>(
    `/api/admin/evaluations/${evaluationId}`
  );
  const rubricId = detail?.evaluation.rubricId ?? "";
  const subjectId = detail?.evaluation.subjectId ?? "";
  const { data: rubric } = useAdminFetch<RubricDetail>(
    rubricId ? `/api/admin/rubrics/${rubricId}` : ""
  );
  const { data: coverage } = useAdminFetch<Coverage>(
    subjectId ? `/api/admin/evaluations/coverage?subjectId=${subjectId}` : ""
  );

  const [rows, setRows] = useState<Record<string, Row>>({});
  const [globalComment, setGlobalComment] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const [busy, setBusy] = useState<"save" | "publish" | null>(null);

  // Hidratación una sola vez con detalle + matriz (patrón settings-form).
  if (!hydrated && detail && rubric) {
    setHydrated(true);
    const byCriteria = new Map(detail.scores.map((s) => [s.criteriaId, s]));
    setRows(
      Object.fromEntries(
        rubric.criteria.map((c) => {
          const existing = byCriteria.get(c.id);
          return [c.id, { levelId: existing?.levelId ?? UNSET, comment: existing?.comment ?? "" }];
        })
      )
    );
    setGlobalComment(detail.evaluation.globalComment ?? "");
  }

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

  if (loading && !detail) {
    return (
      <Card className="animate-pulse" aria-busy="true">
        <div className="h-64 bg-muted" />
      </Card>
    );
  }

  if (!detail || !rubric) return null;

  const evaluation = detail.evaluation;
  const isPublished = evaluation.status === "published";
  const levels = [...rubric.levels].sort((a, b) => a.sortOrder - b.sortOrder);
  const criteria = [...rubric.criteria].sort((a, b) => a.sortOrder - b.sortOrder);
  const levelScore = new Map(levels.map((l) => [l.id, l.score]));
  const scoredRows = Object.values(rows).filter((r) => r.levelId !== UNSET);
  const liveTotal = computeTotalScore(
    scoredRows.map((r) => ({ score: levelScore.get(r.levelId) ?? 0 }))
  );
  const maxScore = computeMaxScore(criteria.length);
  const pending = criteria.length - scoredRows.length;

  const save = async () => {
    const scores = Object.entries(rows)
      .filter(([, row]) => row.levelId !== UNSET)
      .map(([criteriaId, row]) => ({
        criteriaId,
        levelId: row.levelId,
        comment: row.comment.trim() ? row.comment.trim() : null,
      }));
    if (scores.length === 0) {
      toast.error("Puntúa al menos un criterio");
      return;
    }
    setBusy("save");
    try {
      const res = await fetch(`/api/admin/evaluations/${evaluationId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scores, globalComment: globalComment.trim() || null }),
      });
      if (!res.ok) throw new Error(await parseAdminError(res));
      toast.success("Borrador guardado");
      reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Error al guardar");
    } finally {
      setBusy(null);
    }
  };

  const publish = async () => {
    setBusy("publish");
    try {
      const res = await fetch(`/api/admin/evaluations/${evaluationId}/publish`, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const message =
          body.code === "INCOMPLETE"
            ? `Faltan ${body.missingCriteria} criterios por puntuar`
            : body.code === "VERSION_CONFLICT"
              ? "Conflicto de versión: reintenta la publicación"
              : body.error ?? "Error al publicar";
        toast.error(message);
        reload();
        return;
      }
      toast.success(`Publicada como v${body.evaluation?.version ?? ""}`);
      if (Array.isArray(body.warnings) && body.warnings.includes("ALREADY_PUBLISHED")) {
        toast.warning("Ya existía una versión publicada previa de este sujeto y rúbrica");
      }
      reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Error al publicar");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <CardTitle className="text-base">{rubric.rubric.title}</CardTitle>
              <p className="text-xs text-muted-foreground">
                {criteria.length} criterios ·
                {coverage ? ` cobertura ${coverage.percentage}% (${coverage.covered}/${coverage.total})` : " cobertura…"}
                {coverage?.alreadyEvaluated ? " · ya evaluada" : ""}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={isPublished ? "default" : "secondary"}>
                {isPublished ? `Publicada v${evaluation.version ?? ""}` : "Borrador"}
              </Badge>
              {isPublished && (
                <Button size="sm" asChild>
                  <a href={`/api/admin/evaluations/${evaluationId}/pdf`}>
                    <FileText className="mr-2 h-4 w-4" aria-hidden /> PDF
                  </a>
                </Button>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {isPublished ? (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Criterio</TableHead>
                    <TableHead>Nivel</TableHead>
                    <TableHead className="text-right">Puntaje</TableHead>
                    <TableHead>Comentario</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detail.scores.map((score) => (
                    <TableRow key={score.criteriaId}>
                      <TableCell className="font-medium">{score.criterionName}</TableCell>
                      <TableCell className="text-muted-foreground">{score.levelName}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {score.score}/{levels[0]?.score ?? 4}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{score.comment ?? "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {evaluation.globalComment && (
                <div className="space-y-1">
                  <p className="text-sm font-medium">Comentario global</p>
                  <p className="text-sm text-muted-foreground">{evaluation.globalComment}</p>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3 rounded-md border px-3 py-2">
                <p className="text-sm text-muted-foreground">
                  {pending > 0 ? `${pending} criterio(s) sin puntuar` : "Todos los criterios puntuados"}
                </p>
                <p className="text-sm font-semibold tabular-nums">
                  {liveTotal}/{maxScore} puntos
                </p>
              </div>

              <div className="space-y-3">
                {criteria.map((criterion, i) => {
                  const row = rows[criterion.id] ?? { levelId: UNSET, comment: "" };
                  return (
                    <div key={criterion.id} className="space-y-2 rounded-md border p-3">
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor={`score-${criterion.id}`}>{criterion.name}</Label>
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {row.levelId !== UNSET ? `${levelScore.get(row.levelId) ?? 0}/4` : "—/4"}
                        </span>
                      </div>
                      <Select
                        value={row.levelId}
                        onValueChange={(levelId) =>
                          setRows((prev) => ({ ...prev, [criterion.id]: { ...prev[criterion.id], levelId } }))
                        }
                      >
                        <SelectTrigger id={`score-${criterion.id}`} aria-label={`Nivel de ${criterion.name}`}>
                          <SelectValue placeholder="Selecciona un nivel" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={UNSET}>Sin puntuar</SelectItem>
                          {levels.map((level) => (
                            <SelectItem key={level.id} value={level.id}>
                              {level.name} ({level.score})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Input
                        aria-label={`Comentario del criterio ${i + 1}`}
                        maxLength={2000}
                        placeholder="Comentario (opcional)"
                        value={row.comment}
                        onChange={(e) =>
                          setRows((prev) => ({
                            ...prev,
                            [criterion.id]: { ...prev[criterion.id], comment: e.target.value },
                          }))
                        }
                      />
                    </div>
                  );
                })}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="global-comment">Comentario global (opcional)</Label>
                <Textarea
                  id="global-comment"
                  maxLength={5000}
                  rows={3}
                  value={globalComment}
                  onChange={(e) => setGlobalComment(e.target.value)}
                />
              </div>

              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="outline" disabled={busy !== null} onClick={save}>
                  <Save className="mr-2 h-4 w-4" aria-hidden />
                  {busy === "save" ? "Guardando…" : "Guardar borrador"}
                </Button>
                <Button disabled={busy !== null || pending > 0} onClick={publish}>
                  <Send className="mr-2 h-4 w-4" aria-hidden />
                  {busy === "publish" ? "Publicando…" : "Publicar"}
                </Button>
              </div>
              {pending > 0 && (
                <p className="text-right text-xs text-muted-foreground">
                  Publica solo cuando todos los criterios tengan nivel.
                </p>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* key por estado/versión: al publicar se re-monta y re-trae la serie. */}
      <SeriesPanel
        key={`${subjectId}:${rubricId}:${evaluation.status}:${evaluation.version ?? 0}`}
        subjectId={subjectId}
        rubricId={rubricId}
      />
    </div>
  );
}
