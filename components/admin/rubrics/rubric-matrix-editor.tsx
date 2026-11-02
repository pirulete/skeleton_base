"use client";

/**
 * Panel de detalle de la matriz de una rúbrica (criterios × 4 niveles).
 * Se monta con `key={rubricId}` (A12: re-mount por selección) y trae el
 * detalle con `useAdminFetch` (estados loading/error/empty incluidos).
 */
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAdminFetch } from "@/hooks/use-admin-fetch";

type RubricDetailBody = {
  rubric: { id: string; title: string; status: string; createdAt: string };
  levels: Array<{ id: string; name: string; score: number; sortOrder: number }>;
  criteria: Array<{ id: string; name: string; sortOrder: number }>;
  descriptors: Array<{ id: string; criteriaId: string; levelId: string; text: string }>;
};

const STATUS_LABEL: Record<string, string> = {
  draft: "Borrador",
  active: "Activa",
  archived: "Archivada",
};

export function RubricMatrixEditor({ rubricId }: { rubricId: string }) {
  const { data, loading, error, reload } = useAdminFetch<RubricDetailBody>(
    `/api/admin/rubrics/${rubricId}`
  );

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
    return (
      <Card className="animate-pulse" aria-busy="true">
        <div className="h-64 bg-muted" />
      </Card>
    );
  }

  if (!data) return null;

  const levels = [...data.levels].sort((a, b) => a.sortOrder - b.sortOrder);
  const criteria = [...data.criteria].sort((a, b) => a.sortOrder - b.sortOrder);
  const textBy = new Map(data.descriptors.map((d) => [`${d.criteriaId}:${d.levelId}`, d.text]));

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="text-base">{data.rubric.title}</CardTitle>
            <p className="text-xs text-muted-foreground">
              {criteria.length} criterios · {levels.length} niveles
            </p>
          </div>
          <Badge variant={data.rubric.status === "active" ? "default" : "secondary"}>
            {STATUS_LABEL[data.rubric.status] ?? data.rubric.status}
          </Badge>
        </div>
      </CardHeader>
      <CardContent>
        {criteria.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <p className="text-sm text-muted-foreground">La rúbrica no tiene criterios.</p>
            <Button variant="outline" size="sm" onClick={reload}>
              <RefreshCw className="mr-2 h-4 w-4" aria-hidden /> Recargar
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-40">Criterio</TableHead>
                  {levels.map((level) => (
                    <TableHead key={level.id}>
                      {level.name} ({level.score})
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {criteria.map((criterion) => (
                  <TableRow key={criterion.id}>
                    <TableCell className="font-medium">{criterion.name}</TableCell>
                    {levels.map((level) => (
                      <TableCell key={level.id} className="text-xs text-muted-foreground">
                        {textBy.get(`${criterion.id}:${level.id}`) || "—"}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
