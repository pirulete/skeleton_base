"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { RefreshCw, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MAX_MEDIA_BYTES, MEDIA_MIME_ALLOWLIST } from "@/lib/validations/galleries";
import { parseAdminError } from "@/hooks/use-admin-fetch";

/**
 * Añadir imagen a una galería: `file` XOR `url` (patrón upload-dialog de media).
 * file → upload a blob (MIME/size validados client y server); url → copiada
 * desde /admin/media (host *.vercel-storage.com, validado server-side Zod).
 */
export function GalleryUploadDialog({
  galleryId,
  onUploaded,
  disabled = false,
}: {
  galleryId: string;
  onUploaded: () => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [mode, setMode] = useState<"file" | "url">("file");
  const [url, setUrl] = useState("");
  const [alt, setAlt] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    setMode("file");
    setUrl("");
    setAlt("");
    if (inputRef.current) inputRef.current.value = "";
  };

  const submit = async (file?: File) => {
    if (file) {
      if (!MEDIA_MIME_ALLOWLIST.includes(file.type as (typeof MEDIA_MIME_ALLOWLIST)[number])) {
        toast.error("Tipo no permitido (jpeg, png, webp, avif, gif)");
        return;
      }
      if (file.size > MAX_MEDIA_BYTES) {
        toast.error("El archivo supera el límite de 4 MB");
        return;
      }
    } else if (!url.trim()) {
      toast.error("Indica un archivo o una URL de blob");
      return;
    }

    setUploading(true);
    try {
      const form = new FormData();
      if (file) {
        form.append("file", file);
      } else {
        form.append("url", url.trim());
      }
      if (alt.trim()) form.append("alt", alt.trim());
      const res = await fetch(`/api/admin/galleries/${galleryId}/images`, {
        method: "POST",
        body: form,
      });
      if (!res.ok) throw new Error(await parseAdminError(res));
      toast.success("Imagen añadida");
      onUploaded();
      setOpen(false);
      reset();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Error al añadir imagen");
    } finally {
      setUploading(false);
    }
  };

  if (disabled) {
    return (
      <Button disabled aria-disabled title="Storage no configurado (BLOB_READ_WRITE_TOKEN)">
        <Upload className="mr-2 h-4 w-4" aria-hidden />
        Añadir imagen
      </Button>
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Upload className="mr-2 h-4 w-4" aria-hidden />
          Añadir imagen
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Añadir imagen</DialogTitle>
          <DialogDescription>
            jpeg, png, webp, avif o gif · máximo 4 MB — o pega una URL de blob (host
            *.vercel-storage.com).
          </DialogDescription>
        </DialogHeader>

        <div className="flex gap-2" role="radiogroup" aria-label="Origen de la imagen">
          <Button
            type="button"
            size="sm"
            variant={mode === "file" ? "default" : "outline"}
            aria-pressed={mode === "file"}
            onClick={() => setMode("file")}
          >
            Subir archivo
          </Button>
          <Button
            type="button"
            size="sm"
            variant={mode === "url" ? "default" : "outline"}
            aria-pressed={mode === "url"}
            onClick={() => setMode("url")}
          >
            Usar URL
          </Button>
        </div>

        {mode === "file" ? (
          <input
            ref={inputRef}
            type="file"
            accept={MEDIA_MIME_ALLOWLIST.join(",")}
            disabled={uploading}
            aria-label="Seleccionar imagen"
            className="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-primary-foreground"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) submit(file);
            }}
          />
        ) : (
          <div className="space-y-2">
            <Label htmlFor="gallery-image-url">URL de blob</Label>
            <Input
              id="gallery-image-url"
              type="url"
              placeholder="https://…vercel-storage.com/…"
              value={url}
              disabled={uploading}
              onChange={(e) => setUrl(e.target.value)}
            />
          </div>
        )}

        <div className="space-y-2">
          <Label htmlFor="gallery-image-alt">Texto alternativo (opcional)</Label>
          <Input
            id="gallery-image-alt"
            maxLength={300}
            placeholder="Describe la imagen"
            value={alt}
            disabled={uploading}
            onChange={(e) => setAlt(e.target.value)}
          />
        </div>

        {mode === "url" && (
          <Button type="button" disabled={uploading} onClick={() => submit()}>
            Añadir
          </Button>
        )}

        {uploading && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <RefreshCw className="h-4 w-4 animate-spin" aria-hidden />
            Subiendo…
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
