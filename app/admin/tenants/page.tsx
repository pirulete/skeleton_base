import { validateAdmin } from "@/lib/auth/admin-guard";
import { listTenants } from "@/lib/db/queries/tenant-queries";
import { TenantsTable } from "@/components/admin/tenants/tenants-table";
import type { Tenant } from "@/lib/db/schema";

/**
 * /admin/tenants — registro/CRUD de tenants (capability
 * `platform.tenants.manage`, solo SUPER_ADMIN; el page guard redirige al resto
 * a /dashboard). Server component: guard + fetch inicial con SQL real; la tabla
 * es client. Degradado (patrón contacts O4): si `public.tenants` no existe
 * (migración 0010 sin apply) la página NO 500 → banner + tabla oculta.
 */
export default async function AdminTenantsPage() {
  await validateAdmin("platform.tenants.manage");

  let dbReady = true;
  let initial: { tenants: Tenant[]; total: number } = { tenants: [], total: 0 };
  try {
    initial = await listTenants({ limit: 50, offset: 0 });
  } catch (error) {
    dbReady = false;
    console.error("[admin/tenants] DB no disponible:", error);
  }

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 md:px-6">
      <div>
        <h1 className="text-2xl font-bold">Tenants</h1>
        <p className="text-sm text-muted-foreground">
          Registro de tenants (public.tenants). El schema Postgres de cada tenant se crea
          aparte con npx tsx scripts/provision-tenant.ts &lt;slug&gt;
        </p>
      </div>

      {!dbReady && (
        <div
          role="status"
          className="rounded-md bg-muted px-4 py-3 text-sm text-muted-foreground"
        >
          Migración pendiente — ejecutar pnpm run db:migrate (tabla tenants ausente).
        </div>
      )}

      <TenantsTable
        initialTenants={initial.tenants}
        initialTotal={initial.total}
        dbReady={dbReady}
      />
    </div>
  );
}
