import { Loader2 } from "lucide-react"
import { getDictionary } from "@/lib/i18n/dictionaries"
import { getLocale } from "@/lib/i18n/server"

/**
 * Boundary de carga del route group público (fix Fase 2.2).
 *
 * Sin un `loading.tsx` en el grupo, la transición RSC de Next 16 nunca
 * commitea `history.pushState` (vercel/next.js #100436 / #98684 / #98305):
 * el contenido cambia pero la URL no, y la navegación client se "atasca".
 * Verificado en dev y prod por StreetMove; aquí aplica al par (public)/(app).
 */
export default async function PublicGroupLoading() {
  const t = getDictionary(await getLocale())
  return (
    <div
      className="flex min-h-[50vh] items-center justify-center"
      role="status"
      aria-label={t.states.loading}
    >
      <Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden />
    </div>
  )
}
