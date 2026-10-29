import { validateAdmin } from "@/lib/auth/admin-guard";
import { listFiles } from "@/lib/db/queries/files";
import { isBlobConfigured } from "@/lib/blob/client";
import { MediaGrid } from "@/components/admin/media/media-grid";

/**
 * /admin/media — media manager (capability `media.manage`).
 * Server component: guard + fetch inicial con SQL real; grid/upload son client.
 * Degradado (§7): sin BLOB_READ_WRITE_TOKEN la página carga y el grid muestra
 * aviso + upload deshabilitado (GET solo toca DB).
 */
export default async function AdminMediaPage() {
  await validateAdmin("media.manage");
  const { files, total } = await listFiles({ limit: 50, offset: 0 });
  const storageConfigured = isBlobConfigured();

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 md:px-6">
      <div>
        <h1 className="text-2xl font-bold">Media</h1>
        <p className="text-sm text-muted-foreground">
          Biblioteca de imágenes (máx. 4 MB · jpeg, png, webp, avif, gif)
        </p>
      </div>
      <MediaGrid
        initialFiles={files}
        initialTotal={total}
        storageConfigured={storageConfigured}
      />
    </div>
  );
}
