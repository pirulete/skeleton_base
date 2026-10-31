import { validateAdmin } from "@/lib/auth/admin-guard";
import { listGalleries } from "@/lib/db/queries/galleries";
import { isBlobConfigured } from "@/lib/blob/client";
import { GalleryList } from "@/components/admin/galleries/gallery-list";
import { GalleryPanel } from "@/components/admin/galleries/gallery-panel";

type SearchParams = Promise<{ g?: string }>;

/**
 * /admin/galleries — panel de galerías (capability `galleries.manage`).
 * Server component: guard + fetch inicial con SQL real. La selección vive en
 * `?g={id}` (sin estado compartido entre client components); el detalle (`?g=`)
 * se monta como client con fetch propio, el listado recibe los datos SSR.
 * Degradación (§7): sin token la página carga; subir archivos queda deshabilitado.
 */
export default async function AdminGalleriesPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await validateAdmin("galleries.manage");
  const { g: selectedId } = await searchParams;
  const { galleries, total } = await listGalleries({ limit: 50 });
  const storageConfigured = isBlobConfigured();

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 md:px-6">
      <div>
        <h1 className="text-2xl font-bold">Galerías</h1>
        <p className="text-sm text-muted-foreground">
          Galerías de fotos del CMS · máximo 20 imágenes por galería
        </p>
      </div>

      <div className={selectedId ? "grid gap-6 xl:grid-cols-2" : "grid gap-6"}>
        <GalleryList
          initialGalleries={galleries}
          initialTotal={total}
          selectedId={selectedId}
        />
        {selectedId && (
          <GalleryPanel
            key={selectedId}
            galleryId={selectedId}
            storageConfigured={storageConfigured}
          />
        )}
      </div>
    </div>
  );
}
