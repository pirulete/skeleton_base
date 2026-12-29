import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { auth } from "@/auth"
import { validateAdmin } from "@/lib/auth/admin-guard"
import { hasCapability } from "@/lib/auth/role-utils"
import { getPageById } from "@/lib/db/queries/marketing/pages"
import { listSectionsByPage } from "@/lib/db/queries/marketing/sections"
import { hasDraft, listDraftSections } from "@/lib/db/queries/marketing/drafts"
import { SectionBlock } from "@/components/marketing/section-block"

export const dynamic = "force-dynamic"

type Params = { params: Promise<{ id: string }> }
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** UUID → exists → ACTIVE+admin.access. Sin esto → 404 (nunca redirect, nunca filtra existencia). */
async function loadPageOr404(id: string) {
  if (!UUID_RE.test(id)) notFound()
  const page = await getPageById(id)
  if (!page) notFound()
  const session = await auth()
  if (!(session && session.user.status === "ACTIVE" &&
    hasCapability(session.user.role, "admin.access"))) notFound()
  return page
}

// OJO (D1/D3): el guard vive en generateMetadata a propósito — corre ANTES del
// boundary de streaming ((public)/loading.tsx) y solo así preserva notFound()
// un 404 real; mid-stream sería soft-404 (HTTP 200 + noindex).
export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const page = await loadPageOr404((await params).id)
  return { title: `Preview: ${page.title}`, robots: { index: false, follow: false } }
}

export default async function PreviewPage({ params }: Params) {
  const { id } = await params
  const page = await loadPageOr404(id)
  await validateAdmin() // defensa en profundidad — inalcanzable por D1
  // Fase J: con borrador activo el preview muestra las filas DRAFT (el estado
  // que se edita); sin borrador, las live. Query DESPUÉS de los guards (no
  // filtra existencia a no-admins — el guard de metadata ya devolvió 404).
  const draftActive = await hasDraft(id)
  const sections = draftActive ? await listDraftSections(id) : await listSectionsByPage(id)
  return (
    <div>
      {draftActive && (
        <div className="sticky top-0 z-50 bg-amber-500/15 px-3 py-1.5 text-center text-xs font-medium text-amber-700 dark:text-amber-400">
          Borrador — no publicado
        </div>
      )}
      {!draftActive && page.status === "draft" && (
        <div className="sticky top-0 z-50 bg-muted px-3 py-1.5 text-center text-xs font-medium text-muted-foreground">
          Borrador
        </div>
      )}
      {sections.map((s) => (
        <SectionBlock key={s.id} blockType={s.blockType} config={s.config} />
      ))}
    </div>
  )
}
