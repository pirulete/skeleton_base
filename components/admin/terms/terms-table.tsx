"use client";

import { useState } from "react";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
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
} from "@/components/ui/alert-dialog";
import { TermsDialog } from "./terms-dialog";
import { AcceptancesDialog } from "./acceptances-dialog";
import { useAdminFetch } from "@/hooks/use-admin-fetch";

/** Row del listado admin — subset serializable de terms_versions + conteos. */
export type TermsVersionRow = {
  id: string;
  versionNumber: number;
  title: string;
  content: string;
  summary: string | null;
  isCurrent: number;
  isBlocking: number;
  publishedAt: Date | string | null;
  createdAt: Date | string;
  acceptanceCount: number;
  creator: { firstName: string | null; lastName: string | null } | null;
};

function formatDate(value: string | Date): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${date.getFullYear()}`;
}

/**
 * Tabla de versiones de T&C (Fase N, F4): badges draft/vigente, acciones por
 * fila (Editar solo drafts, Publicar con AlertDialog, Ver aceptaciones) +
 * creación de borrador. Tras cada mutación se recarga el listado (SQL real).
 */
export function TermsTable({ initialVersions }: { initialVersions: TermsVersionRow[] }) {
  const { data, loading, error, reload } = useAdminFetch<{ versions: TermsVersionRow[] }>(
    "/api/admin/terms"
  );
  const versions = data?.versions ?? initialVersions;

  const [publishing, setPublishing] = useState<TermsVersionRow | null>(null);
  const [acceptancesFor, setAcceptancesFor] = useState<TermsVersionRow | null>(null);

  const publish = async () => {
    if (!publishing) return;
    try {
      const res = await fetch(`/api/admin/terms/${publishing.id}/publish`, {
        method: "POST",
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(body?.error ?? `Error ${res.status}`);
        return;
      }
      toast.success(`v${publishing.versionNumber} publicada`);
      setPublishing(null);
      reload();
    } catch {
      toast.error("Error de red");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {versions.length} versiones
          {loading && <RefreshCw className="ml-2 inline h-3 w-3 animate-spin" aria-hidden />}
        </p>
        <TermsDialog onSaved={reload} />
      </div>

      {error ? (
        <Card className="flex flex-col items-center justify-center gap-3 py-16 text-center">
          <p className="text-sm text-destructive">{error}</p>
          <Button variant="outline" size="sm" onClick={reload}>
            Reintentar
          </Button>
        </Card>
      ) : versions.length === 0 ? (
        <Card className="flex flex-col items-center justify-center gap-2 py-16 text-center">
          <p className="text-sm text-muted-foreground">
            Sin versiones todavía — crea el primer borrador
          </p>
        </Card>
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Versión</TableHead>
                <TableHead>Título</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead>Bloqueante</TableHead>
                <TableHead>Aceptaciones</TableHead>
                <TableHead>Creado</TableHead>
                <TableHead>
                  <span className="sr-only">Acciones</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {versions.map((version) => (
                <TableRow key={version.id}>
                  <TableCell className="font-medium">v{version.versionNumber}</TableCell>
                  <TableCell className="max-w-xs truncate">{version.title}</TableCell>
                  <TableCell>
                    {version.isCurrent === 1 ? (
                      <Badge variant="default">Vigente</Badge>
                    ) : (
                      <Badge variant="outline">Borrador</Badge>
                    )}
                  </TableCell>
                  <TableCell>{version.isBlocking === 1 ? "Sí" : "No"}</TableCell>
                  <TableCell>{version.acceptanceCount}</TableCell>
                  <TableCell>{formatDate(version.createdAt)}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      {version.isCurrent === 1 ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setAcceptancesFor(version)}
                        >
                          Aceptaciones
                        </Button>
                      ) : (
                        <>
                          <TermsDialog version={version} onSaved={reload} />
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setPublishing(version)}
                          >
                            Publicar
                          </Button>
                        </>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <AlertDialog
        open={publishing !== null}
        onOpenChange={(next) => {
          if (!next) setPublishing(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Publicar v{publishing?.versionNumber}</AlertDialogTitle>
            <AlertDialogDescription>
              Esta versión pasará a ser la vigente: todos los usuarios ACTIVE deberán
              aceptarla de nuevo en su próximo acceso al área privada.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={publish}>Publicar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Montaje condicional: el hook de fetch solo existe con una versión válida. */}
      {acceptancesFor && (
        <AcceptancesDialog
          version={acceptancesFor}
          onClose={() => setAcceptancesFor(null)}
        />
      )}
    </div>
  );
}
