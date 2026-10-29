"use client"

import type { z } from "zod"

import { Section, SectionHeader } from "@/components/ui/section"
import { EmptyState } from "@/components/marketing/block-states"
import type { profileGridSchema } from "@/lib/marketing/schemas"

type ProfileGridConfig = z.infer<typeof profileGridSchema>

/**
 * Preview admin del domain block Profile Grid. Componente client sin DB:
 * el dato real vive en `domain_profiles` y lo lee ProfileGridBlock (server)
 * en el sitio público; aquí solo se muestra la config del bloque.
 */
export function ProfileGridPreview({
  config,
  className,
}: {
  config: ProfileGridConfig
  className?: string
}) {
  return (
    <Section className={className}>
      <SectionHeader title={config.title || "Perfiles"} centered />
      <EmptyState
        title="Vista previa del bloque"
        hint="Los perfiles se leen de domain_profiles en el sitio público."
      />
    </Section>
  )
}
