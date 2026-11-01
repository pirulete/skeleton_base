import { validateAdmin } from "@/lib/auth/admin-guard";
import { listAuditLogs } from "@/lib/db/queries/audit";
import { AuditTable } from "@/components/admin/audit/audit-table";

/**
 * /admin/audit — visor de auditoría (capability `audit.view`, solo
 * SUPER_ADMIN; el page guard redirige al resto a /dashboard).
 * Solo lectura: no existe ningún endpoint de mutación de audit_logs.
 */
export default async function AdminAuditPage() {
  await validateAdmin("audit.view");
  const { logs, total } = await listAuditLogs({ limit: 50, offset: 0 });

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 md:px-6">
      <div>
        <h1 className="text-2xl font-bold">Auditoría</h1>
        <p className="text-sm text-muted-foreground">
          Registro de acciones sensibles (auth, usuarios, contenido) — solo lectura
        </p>
      </div>
      <AuditTable initialLogs={logs} initialTotal={total} />
    </div>
  );
}
