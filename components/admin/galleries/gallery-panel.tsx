"use client";

import { useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ImageOff,
  RefreshCw,
  Save,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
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
import { GalleryUploadDialog } from "./gallery-upload-dialog";
import { parseAdminError, useAdminFetch } from "@/hooks/use-admin-fetch";

type GalleryDetail = {
  gallery: {
    id: string;
    key: string;
    name: string;
    description: string | null;
  };
  images: Array<{
    id: string;
    url: string;
    alt: string;
    sortOrder: number;
    isActive: boolean;
  }>;
};

async function patchJson(url: string, body: unknown): Promise<void> {
  const res = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await parseAdminError(res));
}

/**
 * Detalle de la galería seleccionada: rename/descripción, grid de imágenes con
 * alt / toggle activa / reorder ↑↓ (2 PATCH de swap) / delete, y upload.
 * Banner degradado sin token (CRUD DB operativo, calco /admin/media).
 */
export function GalleryPanel({
  galleryId,
  storageConfigured,
}: {
  galleryId: string;
  storageConfigured: boolean;
}) {
  const { data, loading, error, reload } = useAdminFetch<GalleryDetail>(
    `/api/admin/galleries/${galleryId}`
  );

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [savingMeta, setSavingMeta] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  // Hidrata los campos del form la primera vez que llegan los datos del fetch.
  if (data && loadedFor !== galleryId) {
    setLoadedFor(galleryId);
    setName(data.gallery.name);
    setDescription(data.gallery.description ?? "");
  }

  const saveMeta = async () => {
    setSavingMeta(true);
    try {
      await patchJson(`/api/admin/galleries/${galleryId}`, {
        name,
        description: description || null,
      });
      toast.success("Galería actualizada");
      reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Error al guardar");
    } finally {
      setSavingMeta(false);
    }
  };

  const patchImage = async (
    imageId: string,
    body: { alt?: string; isActive?: boolean; sortOrder?: number },
    errorMessage = "Error al actualizar la imagen"
  ) => {
    setBusyId(imageId);
    try {
      await patchJson(`/api/admin/galleries/${galleryId}/images/${imageId}`, body);
      reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : errorMessage);
    } finally {
      setBusyId(null);
    }
  };

  const move = async (index: number, direction: -1 | 1) => {
    if (!data) return;
    const target = index + direction;
    if (target < 0 || target >= data.images.length) return;
    const current = data.images[index];
    const other = data.images[target];
    setBusyId(current.id);
    try {
      // Swap de sortOrder en 2 PATCH secuenciales (sin drag&drop, §7).
      await patchJson(`/api/admin/galleries/${galleryId}/images/${current.id}`, {
        sortOrder: other.sortOrder,
      });
      await patchJson(`/api/admin/galleries/${galleryId}/images/${other.id}`, {
        sortOrder: current.sortOrder,
      });
      reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Error al reordenar");
      reload();
    } finally {
      setBusyId(null);
    }
  };

  const removeImage = async (imageId: string) => {
    setBusyId(imageId);
    try {
      const res = await fetch(`/api/admin/galleries/${galleryId}/images/${imageId}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error(await parseAdminError(res));
      toast.success("Imagen eliminada");
      reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Error al eliminar");
    } finally {
      setBusyId(null);
    }
  };

  if (error) {
    return (
      <Card className="flex flex-col items-center justify-center gap-3 py-16 text-center">
        <p className="text-sm text-destructive">{error}</p>
        <Button variant="outline" size="sm" onClick={reload}>
          Reintentar
        </Button>
      </Card>
    );
  }

  if (loading && !data) {
    return (
      <Card className="animate-pulse">
        <div className="h-48 bg-muted" />
      </Card>
    );
  }

  if (!data) return null;

  return (
    <div className="space-y-4">
      {!storageConfigured && (
        <Card className="flex items-start gap-2 border-yellow-500/50 bg-yellow-500/10 p-4">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-yellow-600" aria-hidden />
          <div className="text-sm">
            <p className="font-medium">Storage no configurado</p>
            <p className="text-muted-foreground">
              Define <code>BLOB_READ_WRITE_TOKEN</code> en .env.local para subir archivos. El
              resto (renombrar, ordenar, activar/desactivar, borrar) sigue operativo.
            </p>
          </div>
        </Card>
      )}

      <Card className="space-y-4 p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">{data.gallery.name}</h2>
            <p className="font-mono text-xs text-muted-foreground">key: {data.gallery.key}</p>
          </div>
          <GalleryUploadDialog
            galleryId={galleryId}
            onUploaded={reload}
            disabled={!storageConfigured}
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="panel-gallery-name">Nombre</Label>
            <Input
              id="panel-gallery-name"
              maxLength={200}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="panel-gallery-description">Descripción</Label>
            <Input
              id="panel-gallery-description"
              maxLength={2000}
              placeholder="Opcional"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </div>
        <div className="flex justify-end">
          <Button size="sm" disabled={savingMeta} onClick={saveMeta}>
            <Save className="mr-2 h-4 w-4" aria-hidden />
            {savingMeta ? "Guardando…" : "Guardar"}
          </Button>
        </div>
      </Card>

      {data.images.length === 0 ? (
        <Card className="flex flex-col items-center justify-center gap-2 py-12 text-center">
          <p className="text-sm text-muted-foreground">Sin imágenes todavía</p>
          <p className="text-xs text-muted-foreground">
            Añade la primera para usarla en el carrusel público.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.images.map((image, index) => (
            <ImageCard
              key={image.id}
              image={image}
              index={index}
              count={data.images.length}
              busy={busyId === image.id}
              onMove={(direction) => move(index, direction)}
              onPatch={(body) => patchImage(image.id, body)}
              onDelete={() => removeImage(image.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ImageCard({
  image,
  index,
  count,
  busy,
  onMove,
  onPatch,
  onDelete,
}: {
  image: GalleryDetail["images"][number];
  index: number;
  count: number;
  busy: boolean;
  onMove: (direction: -1 | 1) => void;
  onPatch: (body: { alt?: string; isActive?: boolean }) => void;
  onDelete: () => void;
}) {
  const [alt, setAlt] = useState(image.alt);
  const [errored, setErrored] = useState(false);
  const altChanged = alt !== image.alt;

  return (
    <Card className="overflow-hidden">
      <div className="relative aspect-[16/9] bg-muted">
        {!errored ? (
          // Patrón media-grid: blob URL externa; control real = CSP img-src.
          <img
            src={image.url}
            alt={image.alt}
            loading="lazy"
            className="h-full w-full object-cover"
            onError={() => setErrored(true)}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-muted-foreground">
            <ImageOff className="h-8 w-8 opacity-40" aria-hidden />
          </div>
        )}
        {!image.isActive && (
          <span className="absolute left-2 top-2 rounded-full bg-background/90 px-2 py-0.5 text-xs text-muted-foreground">
            Inactiva
          </span>
        )}
      </div>

      <div className="space-y-3 p-3">
        <div className="space-y-1.5">
          <Label htmlFor={`alt-${image.id}`} className="text-xs text-muted-foreground">
            Texto alternativo
          </Label>
          <div className="flex gap-2">
            <Input
              id={`alt-${image.id}`}
              maxLength={300}
              value={alt}
              disabled={busy}
              onChange={(e) => setAlt(e.target.value)}
            />
            <Button
              size="icon"
              variant="outline"
              className="shrink-0"
              disabled={!altChanged || busy}
              aria-label="Guardar alt"
              onClick={() => onPatch({ alt })}
            >
              <Save className="h-4 w-4" aria-hidden />
            </Button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Switch
              id={`active-${image.id}`}
              checked={image.isActive}
              disabled={busy}
              onCheckedChange={(checked) => onPatch({ isActive: checked })}
            />
            <Label htmlFor={`active-${image.id}`} className="text-sm text-muted-foreground">
              Activa
            </Label>
          </div>

          <div className="flex items-center gap-1">
            <Button
              size="icon"
              variant="outline"
              className="h-7 w-7"
              disabled={index === 0 || busy}
              aria-label={`Mover imagen ${index + 1} hacia arriba`}
              onClick={() => onMove(-1)}
            >
              <ArrowUp className="h-3.5 w-3.5" aria-hidden />
            </Button>
            <Button
              size="icon"
              variant="outline"
              className="h-7 w-7"
              disabled={index === count - 1 || busy}
              aria-label={`Mover imagen ${index + 1} hacia abajo`}
              onClick={() => onMove(1)}
            >
              <ArrowDown className="h-3.5 w-3.5" aria-hidden />
            </Button>

            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  size="icon"
                  variant="destructive"
                  className="h-7 w-7"
                  disabled={busy}
                  aria-label="Eliminar imagen"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>¿Eliminar imagen?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Se borrará de la galería y del storage. Esta acción no se puede deshacer.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancelar</AlertDialogCancel>
                  <AlertDialogAction onClick={onDelete}>Eliminar</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>

        {busy && (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <RefreshCw className="h-3 w-3 animate-spin" aria-hidden />
            Guardando…
          </p>
        )}
      </div>
    </Card>
  );
}
