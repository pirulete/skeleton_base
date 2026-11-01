"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
import type { AuditLogSafe } from "@/lib/db/queries/audit";

const PAGE_SIZE = 50;

const ACTION_FILTERS: Array<{ value: string | null; label: string }> = [
  { value: null, label: "Todas" },
  { value: "CREATE", label: "CREATE" },
  { value: "UPDATE", label: "UPDATE" },
  { value: "DELETE", label: "DELETE" },
  { value: "LOGIN", label: "LOGIN" },
  { value: "LOGOUT", label: "LOGOUT" },
  { value: "CHANGE_PASSWORD", label: "CHANGE_PASSWORD" },
  { value: "VERIFY_EMAIL", label: "VERIFY_EMAIL" },
];

/** Formato fecha+hora local manual (sin Intl) → sin mismatch server/client. */
function formatDateTime(value: string | Date): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const mi = String(date.getMinutes()).padStart(2, "0");
  return `${dd}/${mm}/${date.getFullYear()} ${hh}:${mi}`;
}

/**
 * Visor de auditoría (patrón cavour adaptado al contrato AuditLogSafe):
 * actor (email vía join aditivo O4) + acción + metadata JSON colapsable.
 * Filtros action/from/to por querystring (mismo patrón que la tabla de users).
 */
export function AuditTable({
  initialLogs,
  initialTotal,
}: {
  initialLogs: AuditLogSafe[];
  initialTotal: number;
}) {
  const searchParams = useSearchParams();
  const rawAction = searchParams.get("action");
  const action = ACTION_FILTERS.some((f) => f.value === rawAction) ? rawAction : null;
  const from = searchParams.get("from");
  const to = searchParams.get("to");

  return (
    <AuditTableInner
      key={`${action ?? ""}|${from ?? ""}|${to ?? ""}`}
      initialLogs={initialLogs}
      initialTotal={initialTotal}
      filters={{ action, from, to }}
    />
  );
}

function AuditTableInner({
  initialLogs,
  initialTotal,
  filters,
}: {
  initialLogs: AuditLogSafe[];
  initialTotal: number;
  filters: { action: string | null; from: string | null; to: string | null };
}) {
  const [offset, setOffset] = useState(0);

  const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
  if (filters.action) params.set("action", filters.action);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  const { data, loading, error, reload } = useAdminFetch<{
    logs: AuditLogSafe[];
    total: number;
  }>(`/api/admin/audit?${params.toString()}`);

  const logs = data?.logs ?? initialLogs;
  const total = data?.total ?? initialTotal;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Filtrar por acción" className="flex flex-wrap items-center gap-2">
          {ACTION_FILTERS.map((filter) => {
            const href = filter.value ? `/admin/audit?action=${filter.value}` : "/admin/audit";
            const active = filter.value === filters.action;
            return (
              <Link
                key={filter.label}
                href={href}
                scroll={false}
                aria-current={active ? "page" : undefined}
                className={
                  active
                    ? "rounded-full bg-muted px-3 py-1 text-sm font-medium text-foreground"
                    : "rounded-full px-3 py-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
                }
              >
                {filter.label}
              </Link>
            );
          })}
        </nav>
        <p className="whitespace-nowrap text-sm text-muted-foreground">
          {total} eventos
          {loading && <RefreshCw className="ml-2 inline h-3 w-3 animate-spin" aria-hidden />}
        </p>
      </div>

      {error ? (
        <Card className="flex flex-col items-center justify-center gap-3 py-16 text-center">
          <p className="text-sm text-destructive">{error}</p>
          <Button variant="outline" size="sm" onClick={reload}>
            Reintentar
          </Button>
        </Card>
      ) : logs.length === 0 ? (
        <Card className="flex flex-col items-center justify-center gap-2 py-16 text-center">
          <p className="text-sm text-muted-foreground">Sin eventos de auditoría</p>
        </Card>
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Fecha</TableHead>
                <TableHead>Actor</TableHead>
                <TableHead>Acción</TableHead>
                <TableHead>Entidad</TableHead>
                <TableHead>IP</TableHead>
                <TableHead>Detalles</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {logs.map((log) => (
                <AuditRow key={log.id} log={log} />
              ))}
            </TableBody>
          </Table>
        </div>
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

/** Fila con metadata JSON colapsable (details/summary nativo, sin JS). */
function AuditRow({ log }: { log: AuditLogSafe }) {
  const details = {
    oldValues: (log.oldValues ?? null) as unknown,
    newValues: (log.newValues ?? null) as unknown,
    metadata: (log.metadata ?? null) as unknown,
  };
  const hasDetails =
    (details.metadata != null && Object.keys(details.metadata as object).length > 0) ||
    details.oldValues != null ||
    details.newValues != null;

  return (
    <TableRow>
      <TableCell className="whitespace-nowrap">{formatDateTime(log.createdAt)}</TableCell>
      <TableCell>{log.actorEmail ?? log.actorId ?? "—"}</TableCell>
      <TableCell>
        <Badge variant="outline">{log.action}</Badge>
      </TableCell>
      <TableCell className="max-w-[12rem] truncate" title={`${log.entityName} ${log.entityId}`}>
        {log.entityName}
      </TableCell>
      <TableCell className="font-mono text-xs">{log.ipAddress ?? "—"}</TableCell>
      <TableCell>
        {hasDetails ? (
          <details>
            <summary className="cursor-pointer text-sm text-muted-foreground">Ver</summary>
            <pre className="mt-2 max-w-md overflow-auto rounded-md bg-muted p-2 text-xs">
              {JSON.stringify(details, null, 2)}
            </pre>
          </details>
        ) : (
          "—"
        )}
      </TableCell>
    </TableRow>
  );
}
