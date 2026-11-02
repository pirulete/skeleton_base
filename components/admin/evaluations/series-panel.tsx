"use client";

/**
 * Serie histórica (sujeto × rúbrica) con tendencia: consume
 * GET /api/admin/evaluations/series (trend ya calculado con `computeTrend`).
 * Estados: default / loading / error / empty.
 */
import { ArrowDown, ArrowUp, Minus, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useAdminFetch } from "@/hooks/use-admin-fetch";

type SeriesResponse = {
  series: Array<{
    id: string;
    version: number | null;
    status: "draft" | "published";
    totalScore: number | null;
    maxScore: number | null;
    publishedAt: string | null;
  }>;
  trend: "up" | "down" | "stable";
};

const TREND = {
  up: { label: "Mejora", icon: ArrowUp, className: "text-emerald-600" },
  down: { label: "Descenso", icon: ArrowDown, className: "text-destructive" },
  stable: { label: "Estable", icon: Minus, className: "text-muted-foreground" },
} as const;

export function SeriesPanel({ subjectId, rubricId }: { subjectId: string; rubricId: string }) {
  const { data, loading, error, reload } = useAdminFetch<SeriesResponse>(
    `/api/admin/evaluations/series?subjectId=${subjectId}&rubricId=${rubricId}`
  );

  const trendInfo = data ? TREND[data.trend] : null;
  const TrendIcon = trendInfo?.icon ?? Minus;

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <CardTitle className="text-base">Historial y tendencia</CardTitle>
          {trendInfo && (
            <Badge variant="outline" className={trendInfo.className}>
              <TrendIcon className="mr-1 h-3 w-3" aria-hidden />
              {trendInfo.label}
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {error ? (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <p className="text-sm text-destructive">{error}</p>
            <Button variant="outline" size="sm" onClick={reload}>
              Reintentar
            </Button>
          </div>
        ) : loading && !data ? (
          <div className="h-20 animate-pulse rounded-md bg-muted" aria-busy="true" />
        ) : !data || data.series.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Sin evaluaciones para este sujeto y rúbrica.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {data.series.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <div className="flex items-center gap-2">
                  <Badge variant={item.status === "published" ? "default" : "secondary"}>
                    {item.version ? `v${item.version}` : "borrador"}
                  </Badge>
                  <span className="text-muted-foreground">
                    {item.publishedAt
                      ? new Date(item.publishedAt).toLocaleDateString()
                      : "sin publicar"}
                  </span>
                </div>
                <span className="tabular-nums">
                  {item.totalScore ?? "—"}/{item.maxScore ?? "—"}
                </span>
              </li>
            ))}
          </ul>
        )}
        {loading && data && (
          <RefreshCw className="ml-auto mt-2 h-3 w-3 animate-spin text-muted-foreground" aria-hidden />
        )}
      </CardContent>
    </Card>
  );
}
