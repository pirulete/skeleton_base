/**
 * Fragmento que inyecta el op `domain-blocks-registry` de anchors.json sobre
 * components/marketing/section-block.tsx del target (ya existe con gallery:
 * el skeleton lo crea en la Fase H). El op no usa @@SNIPPET@@ porque el
 * inlineStrip de imports rompería el `import { ProfileGridBlock }` — el
 * replace literal vive en anchors.json y este archivo es su referencia
 * (transpila en el drift guard por nombre).
 */
import type { ReactNode } from "react"

import { GalleryBlock } from "./blocks/gallery"
import { ProfileGridBlock } from "./blocks/profile-grid"

type DomainBlockComponent = (props: { config: never; className?: string }) => ReactNode | Promise<ReactNode>

/** Registro de domain blocks (server-only). Ausente ⇒ se delega a BlockRenderer (tolerancia intacta). */
const DOMAIN_BLOCKS: Record<string, DomainBlockComponent> = {
  gallery: GalleryBlock,
  profile_grid: ProfileGridBlock,
}
