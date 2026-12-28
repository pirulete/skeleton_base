"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAdminFetch } from "@/hooks/use-admin-fetch";
import type { TermsVersionRow } from "./terms-table";

const PAGE_SIZE = 20;

type Acceptance = {
  id: string;
  userId: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  ipAddress: string | null;
  acceptedAt: string;
};

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${date.getFullYear()} ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** Aceptantes de la versión vigente, paginados (Fase N, F4). */
export function AcceptancesDialog({
  version,
  onClose,
}: {
  version: TermsVersionRow | null;
  onClose: () => void;
}) {
  const [offset, setOffset] = useState(0);
  const { data, loading, error } = useAdminFetch<{
    acceptances: Acceptance[];
    total: number;
  }>(
    version
      ? `/api/admin/terms/${version.id}/acceptances?limit=${PAGE_SIZE}&offset=${offset}`
      : ""
  );

  const acceptances = data?.acceptances ?? [];
  const total = data?.total ?? 0;

  return (
    <Dialog
      open={version !== null}
      onOpenChange={(next) => {
        if (!next) {
          setOffset(0);
          onClose();
        }
      }}
    >
      {/* Fix Fase 2.1: tope de altura + scroll interno (la tabla de
          aceptaciones es de altura no acotada; Radix bloquea el scroll del body). */}
      <DialogContent className="max-h-[85vh] flex flex-col max-w-2xl">
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Aceptaciones — v{version?.versionNumber}</DialogTitle>
          <DialogDescription>
            Usuarios que aceptaron esta versión de los Términos.
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : loading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <RefreshCw className="h-3 w-3 animate-spin" aria-hidden /> Cargando…
          </p>
        ) : acceptances.length === 0 ? (
          <p className="text-sm text-muted-foreground">Sin aceptaciones todavía</p>
        ) : (
          <>
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Usuario</TableHead>
                    <TableHead>IP</TableHead>
                    <TableHead>Aceptado</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {acceptances.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>
                        {row.firstName} {row.lastName}
                        <span className="block text-xs text-muted-foreground">{row.email}</span>
                      </TableCell>
                      <TableCell className="font-mono text-xs">{row.ipAddress ?? "—"}</TableCell>
                      <TableCell>{formatDateTime(row.acceptedAt)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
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
          </>
        )}
      </div>
      </DialogContent>
    </Dialog>
  );
}
