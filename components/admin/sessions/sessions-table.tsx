"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
import { useAdminFetch } from "@/hooks/use-admin-fetch";
import type { SessionSafe } from "@/lib/db/queries/admin-sessions";

const PAGE_SIZE = 50;

const STATUS_FILTERS: Array<{ value: string; label: string }> = [
  { value: "active", label: "Activas" },
  { value: "all", label: "Todas" },
];

/** Formato local manual (sin Intl) → sin riesgo de mismatch server/client. */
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
 * Tabla de sesiones (patrón users-table: filtros por URL, A12 re-mount por
 * `key`). Revoke por fila con AlertDialog — D3: si la sesión es la propia,
 * el texto avierte explícitamente. Revoke-todas-por-usuario en la fila.
 */
export function SessionsTable({
  currentUserId,
  initialSessions,
  initialTotal,
}: {
  currentUserId: string;
  initialSessions: SessionSafe[];
  initialTotal: number;
}) {
  const searchParams = useSearchParams();
  const rawStatus = searchParams.get("status");
  const status =
    rawStatus === "all" || rawStatus === "active" ? rawStatus : "active";

  return (
    <SessionsTableInner
      key={status}
      currentUserId={currentUserId}
      initialSessions={initialSessions}
      initialTotal={initialTotal}
      status={status}
    />
  );
}

function SessionsTableInner({
  currentUserId,
  initialSessions,
  initialTotal,
  status,
}: {
  currentUserId: string;
  initialSessions: SessionSafe[];
  initialTotal: number;
  status: "active" | "all";
}) {
  const [offset, setOffset] = useState(0);

  const params = new URLSearchParams({
    limit: String(PAGE_SIZE),
    offset: String(offset),
    status,
  });
  const { data, loading, error, reload } = useAdminFetch<{
    sessions: SessionSafe[];
    total: number;
  }>(`/api/admin/sessions?${params.toString()}`);

  const sessions = data?.sessions ?? initialSessions;
  const total = data?.total ?? initialTotal;

  const revoke = async (session: SessionSafe) => {
    try {
      const res = await fetch(`/api/admin/sessions/${session.id}/revoke`, {
        method: "POST",
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(body?.error || `Error ${res.status}`);
        return;
      }
      toast.success("Sesión revocada");
      reload();
    } catch {
      toast.error("Error de red");
    }
  };

  const revokeAllForUser = async (userId: string, email: string | null) => {
    try {
      const res = await fetch(`/api/admin/sessions/user/${userId}/revoke`, {
        method: "POST",
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(body?.error || `Error ${res.status}`);
        return;
      }
      toast.success(
        `${body.revokedCount} sesión(es) revocada(s)${email ? ` de ${email}` : ""}`
      );
      reload();
    } catch {
      toast.error("Error de red");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Filtrar por estado" className="flex flex-wrap items-center gap-2">
          {STATUS_FILTERS.map((filter) => {
            const href = `/admin/sessions?status=${filter.value}`;
            const active = filter.value === status;
            return (
              <Link
                key={filter.value}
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
        <p className="text-sm text-muted-foreground">
          {total} sesiones
          {loading && <RefreshCw className="ml-2 inline h-3 w-3 animate-spin" aria-hidden />}
        </p>
      </div>

      {error ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-md border py-16 text-center">
          <p className="text-sm text-destructive">{error}</p>
          <Button variant="outline" size="sm" onClick={reload}>
            Reintentar
          </Button>
        </div>
      ) : sessions.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-md border py-16 text-center">
          <p className="text-sm text-muted-foreground">Sin sesiones con este filtro</p>
        </div>
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Usuario</TableHead>
                <TableHead>Dispositivo</TableHead>
                <TableHead>IP</TableHead>
                <TableHead>Última actividad</TableHead>
                <TableHead>Expira</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead>
                  <span className="sr-only">Acciones</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sessions.map((row) => {
                const isOwn = row.userId === currentUserId;
                return (
                  <TableRow key={row.id}>
                    <TableCell className="font-medium">
                      {row.userEmail ?? row.userId}
                      {isOwn && (
                        <Badge variant="outline" className="ml-2">
                          tú
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="max-w-[200px] truncate">
                      {row.deviceInfo ?? "—"}
                    </TableCell>
                    <TableCell>{row.ipAddress ?? "—"}</TableCell>
                    <TableCell>{formatDateTime(row.lastActivityAt)}</TableCell>
                    <TableCell>{formatDateTime(row.expiresAt)}</TableCell>
                    <TableCell>
                      <Badge variant={row.status === "active" ? "secondary" : "outline"}>
                        {row.status === "active" ? "Activa" : "Expirada"}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button variant="outline" size="sm">
                              Revocar
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Revocar sesión</AlertDialogTitle>
                              <AlertDialogDescription>
                                {isOwn
                                  ? "Esta es TU propia sesión: revocarla te cerrará la sesión en este dispositivo y tendrás que iniciar sesión de nuevo."
                                  : `${row.userEmail ?? "El usuario"} perderá esta sesión en el siguiente request.`}
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Cancelar</AlertDialogCancel>
                              <AlertDialogAction onClick={() => revoke(row)}>
                                Revocar
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button variant="ghost" size="sm">
                              Todas
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Revocar todas las sesiones</AlertDialogTitle>
                              <AlertDialogDescription>
                                Se cerrarán TODAS las sesiones de{" "}
                                {row.userEmail ?? "este usuario"}
                                {isOwn ? ", incluida la tuya." : "."}
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Cancelar</AlertDialogCancel>
                              <AlertDialogAction
                                onClick={() => revokeAllForUser(row.userId, row.userEmail)}
                              >
                                Revocar todas
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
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
