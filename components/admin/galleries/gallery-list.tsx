"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { Plus, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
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
import { galleryCreateSchema } from "@/lib/validations/galleries";
import { parseAdminError, useAdminFetch } from "@/hooks/use-admin-fetch";

export type GalleryAdmin = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  imageCount: number;
  activeImageCount: number;
  createdAt: string | Date;
  updatedAt: string | Date;
};

const PAGE_SIZE = 50;

/**
 * Listado de galerías (patrón media-grid): search + paginación offset +
 * creación (Zod client) + borrado con confirm. La selección navega a
 * `?g={id}` (server component = dueño del estado, sin estado duplicado).
 */
export function GalleryList({
  initialGalleries,
  initialTotal,
  selectedId,
}: {
  initialGalleries: GalleryAdmin[];
  initialTotal: number;
  selectedId?: string;
}) {
  const router = useRouter();
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Creación
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [key, setKey] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
  if (search) params.set("search", search);
  const { data, loading, error, reload } = useAdminFetch<{
    galleries: GalleryAdmin[];
    total: number;
  }>(`/api/admin/galleries?${params.toString()}`);

  const galleries = data?.galleries ?? initialGalleries;
  const total = data?.total ?? initialTotal;

  const onSearchChange = (value: string) => {
    setSearchInput(value);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      setOffset(0);
      setSearch(value.trim());
    }, 300);
  };

  const create = async () => {
    const parsed = galleryCreateSchema.safeParse({ key, name, description: description || null });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Datos inválidos");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/admin/galleries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      if (!res.ok) throw new Error(await parseAdminError(res));
      const { gallery } = (await res.json()) as { gallery: GalleryAdmin };
      toast.success("Galería creada");
      setOpen(false);
      setKey("");
      setName("");
      setDescription("");
      reload();
      router.push(`/admin/galleries?g=${gallery.id}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Error al crear");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (gallery: GalleryAdmin) => {
    setBusyId(gallery.id);
    try {
      const res = await fetch(`/api/admin/galleries/${gallery.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(await parseAdminError(res));
      toast.success("Galería eliminada");
      if (selectedId === gallery.id) router.push("/admin/galleries");
      reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Error al eliminar");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <label htmlFor="gallery-search" className="sr-only">
            Buscar galería
          </label>
          <Input
            id="gallery-search"
            type="search"
            placeholder="Buscar por nombre o key…"
            value={searchInput}
            onChange={(e) => onSearchChange(e.target.value)}
            className="w-full sm:w-64"
          />
          <p className="whitespace-nowrap text-sm text-muted-foreground">
            {total} galerías
            {loading && <RefreshCw className="ml-2 inline h-3 w-3 animate-spin" aria-hidden />}
          </p>
        </div>

        <Dialog
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            if (!next) {
              setKey("");
              setName("");
              setDescription("");
            }
          }}
        >
          <DialogTrigger asChild>
            <Button>
              <Plus className="mr-2 h-4 w-4" aria-hidden />
              Nueva galería
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Nueva galería</DialogTitle>
              <DialogDescription>
                La key es un slug inmutable (a-z, 0-9, guiones) que usa el block público.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="gallery-key">Key (slug)</Label>
              <Input
                id="gallery-key"
                placeholder="mis-fotos"
                maxLength={100}
                value={key}
                disabled={saving}
                onChange={(e) => setKey(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="gallery-name">Nombre</Label>
              <Input
                id="gallery-name"
                placeholder="Galería de ejemplo"
                maxLength={200}
                value={name}
                disabled={saving}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="gallery-description">Descripción (opcional)</Label>
              <Input
                id="gallery-description"
                placeholder="Contexto de la galería"
                maxLength={2000}
                value={description}
                disabled={saving}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <Button type="button" disabled={saving} onClick={create}>
              {saving ? "Creando…" : "Crear galería"}
            </Button>
          </DialogContent>
        </Dialog>
      </div>

      {error ? (
        <Card className="flex flex-col items-center justify-center gap-3 py-16 text-center">
          <p className="text-sm text-destructive">{error}</p>
          <Button variant="outline" size="sm" onClick={reload}>
            Reintentar
          </Button>
        </Card>
      ) : loading && !data ? (
        <Card className="animate-pulse">
          <div className="h-40 bg-muted" />
        </Card>
      ) : galleries.length === 0 ? (
        <Card className="flex flex-col items-center justify-center gap-2 py-16 text-center">
          <p className="text-sm text-muted-foreground">
            {search ? `Sin resultados para «${search}»` : "Sin galerías todavía"}
          </p>
          {!search && (
            <p className="text-xs text-muted-foreground">
              Crea la primera para embeberla en el CMS.
            </p>
          )}
        </Card>
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nombre</TableHead>
                <TableHead>Key</TableHead>
                <TableHead>Imágenes</TableHead>
                <TableHead>Creada</TableHead>
                <TableHead>
                  <span className="sr-only">Acciones</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {galleries.map((gallery) => (
                <TableRow
                  key={gallery.id}
                  className={selectedId === gallery.id ? "bg-muted/60" : ""}
                >
                  <TableCell>
                    <Link
                      href={`/admin/galleries?g=${gallery.id}`}
                      className="font-medium hover:underline"
                    >
                      {gallery.name}
                    </Link>
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {gallery.key}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {gallery.activeImageCount}/{gallery.imageCount}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {new Date(gallery.createdAt).toLocaleDateString()}
                  </TableCell>
                  <TableCell className="text-right">
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          size="icon"
                          variant="destructive"
                          className="h-7 w-7"
                          disabled={busyId === gallery.id}
                          aria-label={`Eliminar ${gallery.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>¿Eliminar galería?</AlertDialogTitle>
                          <AlertDialogDescription>
                            Se borrará «{gallery.name}» y sus {gallery.imageCount} imágenes
                            (incluidos sus archivos de storage). Esta acción no se puede
                            deshacer.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancelar</AlertDialogCancel>
                          <AlertDialogAction onClick={() => remove(gallery)}>
                            Eliminar
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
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
