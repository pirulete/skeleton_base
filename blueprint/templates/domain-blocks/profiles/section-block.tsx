import type { ReactNode } from "react"

import { parseBlockConfig } from "@/lib/marketing/schemas"
import { BlockRenderer } from "./block-renderer"
import { ProfileGridBlock } from "./blocks/profile-grid"

type DomainBlockComponent = (props: { config: never; className?: string }) => ReactNode | Promise<ReactNode>

/** Registro de domain blocks (server-only). Ausente ⇒ se delega a BlockRenderer (tolerancia intacta). */
const DOMAIN_BLOCKS: Record<string, DomainBlockComponent> = {
  profile_grid: ProfileGridBlock,
}

/**
 * Dispatcher server de secciones públicas: resuelve domain blocks (server
 * components con DB) y delega el resto a BlockRenderer (client, preview admin).
 * Punto de extensión: un nuevo domain block = 1 entrada aquí + sus archivos.
 */
export function SectionBlock({
  blockType,
  config,
  className,
}: {
  blockType: string
  config: unknown
  className?: string
}) {
  const DomainBlock = DOMAIN_BLOCKS[blockType]
  if (!DomainBlock) return <BlockRenderer blockType={blockType} config={config} className={className} />
  const parsed = parseBlockConfig(blockType, config)
  if (!parsed.ok) return null // público: misma tolerancia que BlockRenderer
  return <DomainBlock config={parsed.data as never} className={className} />
}
