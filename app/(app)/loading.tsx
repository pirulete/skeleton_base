import { Loader2 } from "lucide-react"
import { getDictionary } from "@/lib/i18n/dictionaries"
import { getLocale } from "@/lib/i18n/server"

/**
 * Boundary de carga del route group privado (fix Fase 2.2).
 *
 * Mismo motivo que `app/(public)/loading.tsx`: sin Suspense boundary en el
 * grupo, la transición RSC de Next 16 no commitea `history.pushState`
 * (vercel/next.js #100436) → la URL no cambia al navegar dentro del área
 * privada (dashboard ↔ notifications).
 */
export default async function AppGroupLoading() {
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
