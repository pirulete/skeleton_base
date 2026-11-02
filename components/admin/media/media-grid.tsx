"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Link2, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
import { MediaUploadDialog } from "./upload-dialog";
import { parseAdminError, useAdminFetch } from "@/hooks/use-admin-fetch";

export type MediaFile = {
  id: string;
  filename: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  storagePath: string | null;
  blobUrl: string | null;
  createdAt: string | Date;
  provenance: string; // TRUSTED | SUSPICIOUS | OLD_PHOTO | UNVERIFIED (Fase Q)
  sha256?: string | null;
};

/** Estilos del chip de provenance por valor (tokens Tailwind existentes). */
const PROVENANCE_STYLES: Record<string, string> = {
  TRUSTED: "bg-emerald-500/15 text-emerald-600",
  OLD_PHOTO: "bg-amber-500/15 text-amber-600",
  SUSPICIOUS: "bg-destructive/15 text-destructive",
  UNVERIFIED: "bg-muted text-muted-foreground",
};

const PAGE_SIZE = 50;

/** Grid de la biblioteca de media: browse + buscar + paginar + subir + borrar. */
export function MediaGrid({
  initialFiles,
  initialTotal,
  storageConfigured,
}: {
  initialFiles: MediaFile[];
  initialTotal: number;
  storageConfigured: boolean;
}) {
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
  if (search) params.set("search", search);
  const { data, loading, error, reload } = useAdminFetch<{ files: MediaFile[]; total: number }>(
    `/api/admin/media?${params.toString()}`
  );

  const files = data?.files ?? initialFiles;
  const total = data?.total ?? initialTotal;

  const onSearchChange = (value: string) => {
    setSearchInput(value);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      setOffset(0);
      setSearch(value.trim());
    }, 300);
  };

  const remove = async (id: string) => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/admin/media/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(await parseAdminError(res));
      toast.success("Imagen eliminada");
      reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Error al eliminar");
    } finally {
      setBusyId(null);
    }
  };

  const copyUrl = async (file: MediaFile) => {
    if (!file.blobUrl) return;
    try {
      await navigator.clipboard.writeText(file.blobUrl);
      toast.success("URL copiada");
    } catch {
      toast.error("No se pudo copiar la URL");
    }
  };

  return (
    <div className="space-y-4">
      {!storageConfigured && (
        <Card className="flex items-start gap-2 border-yellow-500/50 bg-yellow-500/10 p-4">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-yellow-600" aria-hidden />
          <div className="text-sm">
            <p className="font-medium">Storage no configurado</p>
            <p className="text-muted-foreground">
              Define <code>BLOB_READ_WRITE_TOKEN</code> en .env.local para habilitar subidas. El
              listado existente sigue disponible.
            </p>
          </div>
        </Card>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <label htmlFor="media-search" className="sr-only">
            Buscar imagen
          </label>
          <Input
            id="media-search"
            type="search"
            placeholder="Buscar por nombre…"
            value={searchInput}
            onChange={(e) => onSearchChange(e.target.value)}
            className="w-full sm:w-64"
          />
          <p className="whitespace-nowrap text-sm text-muted-foreground">
            {total} archivos
            {loading && <RefreshCw className="ml-2 inline h-3 w-3 animate-spin" aria-hidden />}
          </p>
        </div>
        <MediaUploadDialog onUploaded={reload} disabled={!storageConfigured} />
      </div>

      {error ? (
        <Card className="flex flex-col items-center justify-center gap-3 py-16 text-center">
          <p className="text-sm text-destructive">{error}</p>
          <Button variant="outline" size="sm" onClick={reload}>
            Reintentar
          </Button>
        </Card>
      ) : loading && !data ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <Card key={i} className="animate-pulse">
              <div className="aspect-square bg-muted" />
            </Card>
          ))}
        </div>
      ) : files.length === 0 ? (
        <Card className="flex flex-col items-center justify-center gap-2 py-16 text-center">
          <p className="text-sm text-muted-foreground">
            {search ? `Sin resultados para «${search}»` : "Sin imágenes todavía"}
          </p>
          {!search && (
            <p className="text-xs text-muted-foreground">Sube la primera para usarla en el equipo.</p>
          )}
        </Card>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {files.map((file) => (
            <Card key={file.id} className="group overflow-hidden">
              <div className="relative aspect-square bg-muted">
                {file.blobUrl ? (
                  <img
                    src={file.blobUrl}
                    alt={file.originalName}
                    className="h-full w-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                    Sin preview
                  </div>
                )}
                <span
                  className={`absolute bottom-2 left-2 rounded-full px-1.5 py-0.5 text-[10px] ${PROVENANCE_STYLES[file.provenance] ?? PROVENANCE_STYLES.UNVERIFIED}`}
                  aria-label={`Provenance: ${file.provenance}`}
                >
                  {file.provenance}
                </span>
                <div className="absolute right-2 top-2 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                  {file.blobUrl && (
                    <Button
                      size="icon"
                      variant="secondary"
                      className="h-7 w-7"
                      onClick={() => copyUrl(file)}
                      aria-label={`Copiar URL de ${file.originalName}`}
                    >
                      <Link2 className="h-3.5 w-3.5" aria-hidden />
                    </Button>
                  )}
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        size="icon"
                        variant="destructive"
                        className="h-7 w-7"
                        disabled={busyId === file.id}
                        aria-label={`Eliminar ${file.originalName}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>¿Eliminar imagen?</AlertDialogTitle>
                        <AlertDialogDescription>
                          Se borrará «{file.originalName}» del storage. Esta acción no se puede
                          deshacer.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancelar</AlertDialogCancel>
                        <AlertDialogAction onClick={() => remove(file.id)}>
                          Eliminar
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </div>
              <p className="truncate px-2 py-1.5 text-xs text-muted-foreground" title={file.originalName}>
                {file.originalName}
              </p>
            </Card>
          ))}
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
