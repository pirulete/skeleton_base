"use client"

import { useRouter } from "next/navigation"
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"

import type { ReportDatum } from "@/lib/admin/report-metrics"

type Datum = ReportDatum & {
  /** Valor crudo del drill-down (día ISO, id de categoría, action…). */
  detailValue?: string
}

type ReportBarChartProps = {
  /** Datos ya agregados en el RSC (`lib/admin/report-metrics.ts`). */
  data: Datum[]
  /** Nombre accesible del gráfico (queda en el `aria-label` del `role="img"`). */
  ariaLabel: string
  /** Texto honesto cuando no hay nada que graficar. */
  emptyMessage: string
  /**
   * Drill-down (Fase 4): con `detailKind`, cada barra es clickeable y navega
   * a `?detail=<kind>:<detailValue>` preservando `detailQuery` (from/to).
   */
  detailKind?: string
  detailQuery?: Record<string, string>
}

/**
 * BarChart genérico de `/admin/reports` — único client component de la página.
 * La agregación ocurre en el RSC (funciones puras de `lib/admin/report-metrics`);
 * acá solo se dibuja. Si no hay datos (o todos en 0) renderiza el empty state
 * en vez de un gráfico inventado.
 *
 * Colores vía tokens CSS `--chart-N` de `globals.css` (mismo sistema que el
 * resto del UI: sin hex hardcodeados).
 */
export function ReportBarChart({
  data,
  ariaLabel,
  emptyMessage,
  detailKind,
  detailQuery,
}: ReportBarChartProps) {
  const router = useRouter()
  const hasData = data.some((datum) => datum.count > 0)
  const drillable = Boolean(detailKind)

  if (!hasData) {
    return (
      <div
        role="status"
        className="flex h-[260px] items-center justify-center px-4 text-center text-sm text-muted-foreground"
      >
        {emptyMessage}
      </div>
    )
  }

  // Con muchas etiquetas (30 días) se preservan los extremos del eje; con
  // pocas se muestran todas.
  const interval = data.length > 12 ? ("preserveStartEnd" as const) : 0

  function goToDetail(datum: Datum | undefined) {
    if (!drillable || !datum?.detailValue) return
    const params = new URLSearchParams(detailQuery)
    params.set("detail", `${detailKind}:${datum.detailValue}`)
    router.push(`/admin/reports?${params.toString()}`)
  }

  return (
    <div
      role="img"
      aria-label={ariaLabel + (drillable ? " — cada barra abre el detalle" : "")}
      className="h-[260px] w-full"
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 8, left: -16 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 11 }}
            angle={-30}
            textAnchor="end"
            height={70}
            interval={interval}
          />
          <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
          <Tooltip />
          <Bar
            dataKey="count"
            fill="var(--chart-1)"
            radius={[4, 4, 0, 0]}
            cursor={drillable ? "pointer" : undefined}
            onClick={drillable ? (datum: Datum) => goToDetail(datum) : undefined}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
