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
import { CreateUserDialog } from "./create-user-dialog";
import { UserActions } from "./user-actions";
import { CsvExportButton } from "@/components/admin/csv-export-button";
import { downloadCsvPaged } from "@/lib/utils";
import { useAdminFetch } from "@/hooks/use-admin-fetch";
import type { UserSafe } from "@/lib/db/queries/users";

const PAGE_SIZE = 50;

const ROLE_FILTERS: Array<{ value: string | null; label: string }> = [
  { value: null, label: "Todos" },
  { value: "USER", label: "Users" },
  { value: "EDITOR", label: "Editors" },
  { value: "ADMIN", label: "Admins" },
  { value: "SUPER_ADMIN", label: "Super admins" },
];

const STATUS_FILTERS: Array<{ value: string | null; label: string }> = [
  { value: null, label: "Todos" },
  { value: "ACTIVE", label: "Activos" },
  { value: "TEMPORARY", label: "Temporales" },
  { value: "LOCKED", label: "Bloqueados" },
];

const ROLE_BADGE: Record<string, "default" | "secondary" | "outline" | "destructive"> = {
  USER: "secondary",
  EDITOR: "outline",
  ADMIN: "default",
  SUPER_ADMIN: "destructive",
};

/** Formato local manual (sin Intl) → sin riesgo de mismatch server/client. */
function formatDate(value: string | Date): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${date.getFullYear()}`;
}

function filterParam(
  params: URLSearchParams,
  name: string,
  allowed: string[]
): string | null {
  const raw = params.get(name);
  return raw && allowed.includes(raw) ? raw : null;
}

/**
 * Tabla de usuarios (patrón cavour adaptado: limit/offset, sin phone).
 * A12: el wrapper lee filtros de la URL y re-monta la tabla por `key`
 * cuando cambian → el offset interno resetea sin setState en efecto.
 */
export function UsersTable({
  initialUsers,
  initialTotal,
}: {
  initialUsers: UserSafe[];
  initialTotal: number;
}) {
  const searchParams = useSearchParams();
  const search = searchParams.get("search")?.trim() || null;
  const role = filterParam(searchParams, "role", ROLE_FILTERS.flatMap((f) => (f.value ? [f.value] : [])));
  const status = filterParam(searchParams, "status", STATUS_FILTERS.flatMap((f) => (f.value ? [f.value] : [])));

  return (
    <UsersTableInner
      key={`${role ?? ""}|${status ?? ""}|${search ?? ""}`}
      initialUsers={initialUsers}
      initialTotal={initialTotal}
      filters={{ role, status, search }}
    />
  );
}

function UsersTableInner({
  initialUsers,
  initialTotal,
  filters,
}: {
  initialUsers: UserSafe[];
  initialTotal: number;
  filters: { role: string | null; status: string | null; search: string | null };
}) {
  const [offset, setOffset] = useState(0);

  const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
  if (filters.search) params.set("search", filters.search);
  if (filters.role) params.set("role", filters.role);
  if (filters.status) params.set("status", filters.status);
  const { data, loading, error, reload } = useAdminFetch<{
    users: UserSafe[];
    total: number;
  }>(`/api/admin/users?${params.toString()}`);

  const users = data?.users ?? initialUsers;
  const total = data?.total ?? initialTotal;

  // Fix Fase 2.4: exporta TODAS las filas del listado filtrado (pagina el
  // endpoint con limit=100 hasta cubrir el total, no solo la página visible).
  async function exportCsv() {
    return downloadCsvPaged<UserSafe>(
      `usuarios-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Nombre", "Email", "Rol", "Estado", "Creado"],
      (u) => [
        `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim(),
        u.email,
        u.role,
        u.status,
        u.createdAt ? new Date(u.createdAt).toISOString() : "",
      ],
      async (pageOffset) => {
        const p = new URLSearchParams({ limit: "100", offset: String(pageOffset) });
        if (filters.search) p.set("search", filters.search);
        if (filters.role) p.set("role", filters.role);
        if (filters.status) p.set("status", filters.status);
        const res = await fetch(`/api/admin/users?${p.toString()}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = (await res.json()) as { users: UserSafe[]; total: number };
        return { items: body.users, total: body.total };
      }
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Filtrar por rol" className="flex flex-wrap items-center gap-2">
          {ROLE_FILTERS.map((filter) => {
            const href = filter.value
              ? `/admin/users?role=${filter.value}`
              : "/admin/users";
            const active = filter.value === filters.role;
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
        <div className="flex items-center gap-3">
          <nav aria-label="Filtrar por estado" className="flex flex-wrap items-center gap-2">
            {STATUS_FILTERS.map((filter) => {
              const href = filter.value
                ? `/admin/users?status=${filter.value}`
                : "/admin/users";
              const active = filter.value === filters.status;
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
          <div className="flex flex-wrap items-center gap-2">
            <CsvExportButton onExport={exportCsv} />
            <CreateUserDialog onCreated={reload} />
          </div>
        </div>
      </div>

      <p className="text-sm text-muted-foreground">
        {total} usuarios
        {loading && <RefreshCw className="ml-2 inline h-3 w-3 animate-spin" aria-hidden />}
      </p>

      {error ? (
        <Card className="flex flex-col items-center justify-center gap-3 py-16 text-center">
          <p className="text-sm text-destructive">{error}</p>
          <Button variant="outline" size="sm" onClick={reload}>
            Reintentar
          </Button>
        </Card>
      ) : users.length === 0 ? (
        <Card className="flex flex-col items-center justify-center gap-2 py-16 text-center">
          <p className="text-sm text-muted-foreground">Sin usuarios con este filtro</p>
        </Card>
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nombre</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Rol</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead>Creado</TableHead>
                <TableHead>
                  <span className="sr-only">Acciones</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((user) => (
                <TableRow key={user.id}>
                  <TableCell className="font-medium">
                    {user.firstName} {user.lastName}
                  </TableCell>
                  <TableCell>{user.email}</TableCell>
                  <TableCell>
                    <Badge variant={ROLE_BADGE[user.role] ?? "secondary"}>{user.role}</Badge>
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        user.status === "LOCKED"
                          ? "destructive"
                          : user.status === "TEMPORARY"
                            ? "outline"
                            : "secondary"
                      }
                    >
                      {user.status}
                    </Badge>
                  </TableCell>
                  <TableCell>{formatDate(user.createdAt)}</TableCell>
                  <TableCell>
                    <UserActions user={user} onChanged={reload} />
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
