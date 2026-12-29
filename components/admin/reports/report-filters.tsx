import Link from "next/link"

/**
 * Filtros de fecha de `/admin/reports` (Fase 4) — **server component sin JS**:
 * los presets son links GET y el rango es un form GET; el RSC lee los
 * `searchParams` y recalcula la ventana. Todo en **UTC** (misma convención que
 * `parseDay`/`resolveWindow` de `lib/admin/report-metrics.ts`) para que el
 * string `YYYY-MM-DD` signifique el mismo día en el server y en el cliente.
 */

function startOfMonthUtc(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
}
function endOfMonthUtc(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
}
function subMonthsUtc(d: Date, n: number): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - n, 1));
}
function subDaysUtc(d: Date, n: number): Date {
  return new Date(d.getTime() - n * 86_400_000);
}
function startOfYearUtc(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
}
function isoUtc(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function ReportFilters({ from, to }: { from: string | null; to: string | null }) {
  const now = new Date();
  const presets = [
    { label: "Este mes", from: startOfMonthUtc(now), to: now },
    { label: "Mes pasado", from: subMonthsUtc(now, 1), to: endOfMonthUtc(subMonthsUtc(now, 1)) },
    { label: "Últimos 30 días", from: subDaysUtc(now, 30), to: now },
    { label: "Este año", from: startOfYearUtc(now), to: now },
  ];
  const hasRange = Boolean(from || to);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <nav aria-label="Presets de fecha" className="flex flex-wrap items-center gap-2">
        {presets.map((preset) => {
          const href = `/admin/reports?from=${isoUtc(preset.from)}&to=${isoUtc(preset.to)}`;
          const active = from === isoUtc(preset.from) && to === isoUtc(preset.to);
          return (
            <Link
              key={preset.label}
              href={href}
              scroll={false}
              aria-current={active ? "page" : undefined}
              className={
                active
                  ? "rounded-full bg-muted px-3 py-1 text-sm font-medium text-foreground"
                  : "rounded-full px-3 py-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
              }
            >
              {preset.label}
            </Link>
          );
        })}
      </nav>

      <form
        method="get"
        action="/admin/reports"
        className="flex flex-wrap items-center gap-2"
        aria-label="Rango de fechas personalizado"
      >
        <label htmlFor="report-from" className="sr-only">
          Desde (YYYY-MM-DD)
        </label>
        <input
          id="report-from"
          type="date"
          name="from"
          defaultValue={from ?? ""}
          className="h-8 rounded-md border border-input bg-background px-2 text-sm"
        />
        <label htmlFor="report-to" className="sr-only">
          Hasta (YYYY-MM-DD)
        </label>
        <input
          id="report-to"
          type="date"
          name="to"
          defaultValue={to ?? ""}
          className="h-8 rounded-md border border-input bg-background px-2 text-sm"
        />
        <button
          type="submit"
          className="h-8 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        >
          Aplicar
        </button>
        {hasRange && (
          <Link
            href="/admin/reports"
            scroll={false}
            className="text-sm text-muted-foreground underline"
          >
            Limpiar
          </Link>
        )}
      </form>
    </div>
  );
}
