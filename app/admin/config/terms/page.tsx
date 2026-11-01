import { validateAdmin } from "@/lib/auth/admin-guard";
import { getTermsVersionsWithCounts } from "@/lib/db/queries/terms";
import { TermsTable } from "@/components/admin/terms/terms-table";

/**
 * /admin/config/terms — versionado de T&C (Fase N, capability `marketing.settings`,
 * D2: SUPER_ADMIN|ADMIN; el page guard redirige al resto a /dashboard).
 * Server component: guard + fetch inicial con SQL real; la tabla es client.
 */
export default async function AdminTermsPage() {
  await validateAdmin("marketing.settings");
  const versions = await getTermsVersionsWithCounts();

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 md:px-6">
      <div>
        <h1 className="text-2xl font-bold">Términos y Condiciones</h1>
        <p className="text-sm text-muted-foreground">
          Versionado de T&C: borradores, publicación de la versión vigente y aceptaciones
        </p>
      </div>
      <TermsTable initialVersions={versions} />
    </div>
  );
}
