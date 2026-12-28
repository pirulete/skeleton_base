"use client"

import * as React from "react"
import { toast } from "sonner"
import { CameraIcon, Trash2Icon } from "lucide-react"

import { Button } from "@/components/ui/button"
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
} from "@/components/ui/alert-dialog"
import { UserAvatar } from "@/components/ui/user-avatar"
import { compressAvatar } from "@/lib/avatar-compression"

const ACCEPTED = "image/jpeg,image/png,image/webp"

/**
 * Editor de foto de perfil (fix Fase 2.5): previsualiza, comprime en el
 * navegador (canvas ≤150×150) y sube a /api/user/avatar. El borrado pide
 * confirmación (destructivo). El estado vive aquí; el server solo persiste.
 */
export function AvatarEditor({
  initialAvatarUrl,
  name,
}: {
  initialAvatarUrl: string | null
  name: string
}) {
  const inputRef = React.useRef<HTMLInputElement>(null)
  const [avatarUrl, setAvatarUrl] = React.useState<string | null>(initialAvatarUrl)
  const [busy, setBusy] = React.useState(false)

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = "" // permite re-seleccionar el mismo archivo
    if (!file) return

    setBusy(true)
    try {
      const compressed = await compressAvatar(file)
      const formData = new FormData()
      formData.append("file", compressed, "avatar.jpg")
      const res = await fetch("/api/user/avatar", { method: "POST", body: formData })
      const body = (await res.json().catch(() => ({}))) as { avatarUrl?: string; error?: string }
      if (!res.ok) throw new Error(body.error ?? "No se pudo subir la foto")
      setAvatarUrl(body.avatarUrl ?? null)
      toast.success("Foto de perfil actualizada")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo subir la foto")
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete() {
    setBusy(true)
    try {
      const res = await fetch("/api/user/avatar", { method: "DELETE" })
      const body = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) throw new Error(body.error ?? "No se pudo eliminar la foto")
      setAvatarUrl(null)
      toast.success("Foto eliminada")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo eliminar la foto")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-6">
      <UserAvatar src={avatarUrl} name={name} size={96} />

      <div className="flex flex-col gap-2">
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED}
          className="sr-only"
          onChange={handleFileChange}
          aria-label="Seleccionar foto de perfil"
          data-testid="avatar-input"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          aria-busy={busy}
        >
          <CameraIcon className="mr-2 h-4 w-4" aria-hidden />
          {busy ? "Subiendo…" : avatarUrl ? "Cambiar foto" : "Subir foto"}
        </Button>

        {avatarUrl && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" variant="outline" size="sm" disabled={busy}>
                <Trash2Icon className="mr-2 h-4 w-4" aria-hidden />
                Eliminar foto
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>¿Eliminar tu foto de perfil?</AlertDialogTitle>
                <AlertDialogDescription>
                  Se borrará la imagen de tu cuenta. Podrías subirla de nuevo después.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction onClick={handleDelete}>Eliminar</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}

        <p className="text-xs text-muted-foreground">
          JPG, PNG o WebP — se recorta y comprime a 150×150 en tu navegador.
        </p>
      </div>
    </div>
  )
}
