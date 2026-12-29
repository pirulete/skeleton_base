"use client";

import { useState } from "react";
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
import { CreateTenantDialog } from "./create-tenant-dialog";
import type { Tenant } from "@/lib/db/schema";

const PAGE_SIZE = 50;

/** Formato local manual (sin Intl) → sin riesgo de mismatch server/client. */
function formatDate(value: string | Date): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${date.getFullYear()}`;
}

/**
 * Tabla de tenants: listado paginado + suspender/reactivar (PATCH status) +
 * registro en dialog (patrón sessions-table: Sonner + AlertDialog).
 */
export function TenantsTable({
  initialTenants,
  initialTotal,
  dbReady,
}: {
  initialTenants: Tenant[];
  initialTotal: number;
  dbReady: boolean;
}) {
  const [offset, setOffset] = useState(0);

  const params = new URLSearchParams({
    limit: String(PAGE_SIZE),
    offset: String(offset),
  });
  const { data, loading, error, reload } = useAdminFetch<{
    tenants: Tenant[];
    total: number;
  }>(`/api/admin/tenants?${params.toString()}`);

  const tenants = data?.tenants ?? initialTenants;
  const total = data?.total ?? initialTotal;

  const setStatus = async (tenant: Tenant, status: "ACTIVE" | "SUSPENDED") => {
    try {
      const res = await fetch(`/api/admin/tenants/${tenant.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(body?.error || `Error ${res.status}`);
        return;
      }
      toast.success(
        status === "SUSPENDED"
          ? `Tenant ${tenant.slug} suspendido`
          : `Tenant ${tenant.slug} reactivado`
      );
      reload();
    } catch {
      toast.error("Error de red");
    }
  };

  // Degradado (patrón contacts O4): sin tabla la página muestra el banner.
  if (!dbReady) return null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {total} tenants
          {loading && <RefreshCw className="ml-2 inline h-3 w-3 animate-spin" aria-hidden />}
        </p>
        <CreateTenantDialog onCreated={reload} />
      </div>

      {error ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-md border py-16 text-center">
          <p className="text-sm text-destructive">{error}</p>
          <Button variant="outline" size="sm" onClick={reload}>
            Reintentar
          </Button>
        </div>
      ) : tenants.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-md border py-16 text-center">
          <p className="text-sm text-muted-foreground">
            Sin tenants registrados — crea el primero para empezar
          </p>
        </div>
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Slug</TableHead>
                <TableHead>Nombre</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead>Creado</TableHead>
                <TableHead>
                  <span className="sr-only">Acciones</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tenants.map((tenant) => (
                <TableRow key={tenant.id}>
                  <TableCell className="font-mono font-medium">{tenant.slug}</TableCell>
                  <TableCell>{tenant.name ?? "—"}</TableCell>
                  <TableCell>
                    <Badge variant={tenant.status === "ACTIVE" ? "secondary" : "destructive"}>
                      {tenant.status === "ACTIVE" ? "Activo" : "Suspendido"}
                    </Badge>
                  </TableCell>
                  <TableCell>{formatDate(tenant.createdAt)}</TableCell>
                  <TableCell>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          variant={tenant.status === "ACTIVE" ? "outline" : "secondary"}
                          size="sm"
                        >
                          {tenant.status === "ACTIVE" ? "Suspender" : "Reactivar"}
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>
                            {tenant.status === "ACTIVE" ? "Suspender tenant" : "Reactivar tenant"}
                          </AlertDialogTitle>
                          <AlertDialogDescription>
                            {tenant.status === "ACTIVE"
                              ? `El tenant ${tenant.slug} dejará de poder seleccionarse (los nuevos selects responden 404). No se borra la fila ni su schema.`
                              : `El tenant ${tenant.slug} volverá a poder seleccionarse.`}
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancelar</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={() =>
                              setStatus(tenant, tenant.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE")
                            }
                          >
                            {tenant.status === "ACTIVE" ? "Suspender" : "Reactivar"}
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </TableCell>
                </TableRow>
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
