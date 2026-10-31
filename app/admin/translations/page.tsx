import { validateAdmin } from "@/lib/auth/admin-guard";
import { isEntityType, type EntityType } from "@/lib/i18n/entity-fields";
import { EntitySelector } from "@/components/admin/translations/entity-selector";
import { TranslationsPanel } from "@/components/admin/translations/translations-panel";

type SearchParams = Promise<{ type?: string; id?: string }>;

/**
 * /admin/translations — panel de traducciones ES→EN (capability `marketing.content`).
 * Server component: guard + selección en la URL (`?type=&id=`, patrón `?g=` de
 * galerías: el server es dueño del estado). El detalle de settings exige
 * `marketing.settings` y lo decide el guard dinámico de la API (§2.2).
 */
export default async function AdminTranslationsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await validateAdmin("marketing.content");
  const { type, id } = await searchParams;
  const entityType: EntityType = isEntityType(type) ? type : "page";

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 md:px-6">
      <div>
        <h1 className="text-2xl font-bold">Traducciones</h1>
        <p className="text-sm text-muted-foreground">
          Traduce el contenido del CMS al inglés · el texto ES es la fuente de solo lectura
        </p>
      </div>

      <EntitySelector entityType={entityType} entityId={id} />
      {id && (
        <TranslationsPanel key={`${entityType}:${id}`} entityType={entityType} entityId={id} />
      )}
    </div>
  );
}
