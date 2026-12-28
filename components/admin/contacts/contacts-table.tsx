"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ContactStatusBadge } from "./contact-status-badge";
import { ContactDetailDialog } from "./contact-detail-dialog";
import { CsvExportButton } from "@/components/admin/csv-export-button";
import { downloadCsvPaged } from "@/lib/utils";
import { useAdminFetch } from "@/hooks/use-admin-fetch";
import type { ContactMessage } from "@/lib/db/schema";

const PAGE_SIZE = 50;

const FILTERS: Array<{ value: string | null; label: string }> = [
  { value: null, label: "Todos" },
  { value: "new", label: "Nuevos" },
  { value: "contacted", label: "Contactados" },
  { value: "closed", label: "Cerrados" },
];

/** Formato local manual (sin Intl) → sin riesgo de mismatch server/client. */
function formatDate(value: string | Date): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${date.getFullYear()}`;
}

function excerpt(message: string): string {
  return message.length > 120 ? `${message.slice(0, 120)}…` : message;
}

/** Bandeja de contactos: filtro por status, paginación offset y triage en modal. */
export function ContactsTable({
  initialContacts,
  initialTotal,
  dbReady,
}: {
  initialContacts: ContactMessage[];
  initialTotal: number;
  dbReady: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [offset, setOffset] = useState(0);

  const rawStatus = searchParams.get("status");
  const status = FILTERS.some((f) => f.value === rawStatus) ? rawStatus : null;

  const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
  if (status) params.set("status", status);
  const { data, loading, error, reload } = useAdminFetch<{
    contacts: ContactMessage[];
    total: number;
  }>(`/api/admin/contacts?${params.toString()}`);

  const contacts = data?.contacts ?? initialContacts;
  const total = data?.total ?? initialTotal;

  // Fix Fase 2.4: exporta TODOS los contactos del listado filtrado (pagina el
  // endpoint hasta cubrir el total).
  async function exportCsv() {
    return downloadCsvPaged<ContactMessage>(
      `contactos-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Nombre", "Email", "Mensaje", "Estado", "Fecha"],
      (c) => [
        c.name,
        c.email,
        c.message,
        c.status,
        c.createdAt ? new Date(c.createdAt).toISOString() : "",
      ],
      async (pageOffset) => {
        const p = new URLSearchParams({ limit: "100", offset: String(pageOffset) });
        if (status) p.set("status", status);
        const res = await fetch(`/api/admin/contacts?${p.toString()}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = (await res.json()) as { contacts: ContactMessage[]; total: number };
        return { items: body.contacts, total: body.total };
      }
    );
  }

  // Degradado (O4): sin tabla la página muestra el banner de migración.
  if (!dbReady) return null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Filtrar por estado" className="flex flex-wrap items-center gap-2">
          {FILTERS.map((filter) => {
            const href = filter.value
              ? `/admin/contacts?status=${filter.value}`
              : "/admin/contacts";
            const active = filter.value === status;
            return (
              <Link
                key={filter.label}
                href={href}
                scroll={false}
                onClick={() => setOffset(0)}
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
          <p className="whitespace-nowrap text-sm text-muted-foreground">
            {total} contactos
            {loading && <RefreshCw className="ml-2 inline h-3 w-3 animate-spin" aria-hidden />}
          </p>
        </div>
      </div>

      {error ? (
        <Card className="flex flex-col items-center justify-center gap-3 py-16 text-center">
          <p className="text-sm text-destructive">{error}</p>
          <Button variant="outline" size="sm" onClick={reload}>
            Reintentar
          </Button>
        </Card>
      ) : contacts.length === 0 ? (
        <Card className="flex flex-col items-center justify-center gap-2 py-16 text-center">
          <p className="text-sm text-muted-foreground">
            {status ? "Sin contactos con este filtro" : "Sin contactos aún"}
          </p>
        </Card>
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nombre</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Mensaje</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead>Fecha</TableHead>
                <TableHead>
                  <span className="sr-only">Acciones</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {contacts.map((contact) => (
                <TableRow key={contact.id}>
                  <TableCell className="font-medium">{contact.name}</TableCell>
                  <TableCell>
                    <a
                      href={`mailto:${contact.email}`}
                      className="underline underline-offset-4"
                    >
                      {contact.email}
                    </a>
                  </TableCell>
                  <TableCell className="max-w-xs truncate" title={contact.message}>
                    {excerpt(contact.message)}
                  </TableCell>
                  <TableCell>
                    <ContactStatusBadge status={contact.status} />
                  </TableCell>
                  <TableCell>{formatDate(contact.createdAt)}</TableCell>
                  <TableCell>
                    <ContactDetailDialog contact={contact} onSaved={reload} />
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
