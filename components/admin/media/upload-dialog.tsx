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
import { MAX_MEDIA_BYTES, MEDIA_MIME_ALLOWLIST } from "@/lib/validations/media";
import { parseAdminError } from "@/hooks/use-admin-fetch";

/** Dialog de subida con validación client-side (MIME/size) + server. */
export function MediaUploadDialog({
  onUploaded,
  disabled = false,
}: {
  onUploaded: () => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFile = async (file: File) => {
    if (!MEDIA_MIME_ALLOWLIST.includes(file.type as (typeof MEDIA_MIME_ALLOWLIST)[number])) {
      toast.error("Tipo no permitido (jpeg, png, webp, avif, gif)");
      return;
    }
    if (file.size > MAX_MEDIA_BYTES) {
      toast.error("El archivo supera el límite de 4 MB");
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/admin/media", { method: "POST", body: form });
      if (res.status === 409) {
        // Duplicado (mismo contenido ya en la biblioteca) — sin fila nueva, sin reload.
        const data = await res.json().catch(() => null);
        toast.error("Archivo duplicado — ya existe en la biblioteca");
        if (data?.existingFile?.blobUrl) toast.info(`URL existente: ${data.existingFile.blobUrl}`);
        return;
      }
      if (!res.ok) throw new Error(await parseAdminError(res));
      toast.success("Imagen subida");
      onUploaded();
      setOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Error al subir");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  if (disabled) {
    return (
      <Button disabled aria-disabled title="Storage no configurado (BLOB_READ_WRITE_TOKEN)">
        <Upload className="mr-2 h-4 w-4" aria-hidden />
        Subir imagen
      </Button>
    );
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Upload className="mr-2 h-4 w-4" aria-hidden />
          Subir imagen
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Subir imagen</DialogTitle>
          <DialogDescription>jpeg, png, webp, avif o gif · máximo 4 MB.</DialogDescription>
        </DialogHeader>
        <input
          ref={inputRef}
          type="file"
          accept={MEDIA_MIME_ALLOWLIST.join(",")}
          disabled={uploading}
          aria-label="Seleccionar imagen"
          className="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-primary-foreground"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleFile(file);
          }}
        />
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
