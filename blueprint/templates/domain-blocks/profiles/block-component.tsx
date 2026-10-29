import type { z } from "zod"

import { Section, SectionHeader } from "@/components/ui/section"
import { cn } from "@/lib/utils"
import type { profileGridSchema } from "@/lib/marketing/schemas"
import { EmptyState } from "@/components/marketing/block-states"
import { safeProfiles } from "@/lib/marketing/domain-cache"

type ProfileGridConfig = z.infer<typeof profileGridSchema>

const COLUMN_CLASSES: Record<number, string> = {
  2: "sm:grid-cols-2",
  3: "sm:grid-cols-2 lg:grid-cols-3",
}

/**
 * Domain block server: lee `domain_profiles` (published, sortOrder asc) con
 * caché tag `domain:profiles`. Errores de DB → [] → empty-state (safe()).
 * Se registra en DOMAIN_BLOCKS (section-block.tsx), no en BLOCKS (client).
 */
export async function ProfileGridBlock({
  config,
  className,
}: {
  config: ProfileGridConfig
  className?: string
}) {
  const profiles = await safeProfiles({ limit: config.limit })

  return (
    <Section className={cn("bg-muted/40", className)}>
      <SectionHeader title={config.title || "Perfiles"} centered />
      {profiles.length === 0 ? (
        <EmptyState
          title="Sin perfiles"
          hint="Agrega perfiles publicados en la tabla domain_profiles."
        />
      ) : (
        <ul className={`grid gap-4 ${COLUMN_CLASSES[config.columns] ?? COLUMN_CLASSES[3]}`}>
          {profiles.map((profile) => (
            <li
              key={profile.id}
              className="flex flex-col items-center gap-2 rounded-xl border border-border bg-card p-6 text-center"
            >
              {profile.avatarUrl ? (
                <img
                  src={profile.avatarUrl}
                  alt={profile.name}
                  className="h-16 w-16 rounded-full object-cover"
                />
              ) : (
                <span
                  aria-hidden
                  className="flex h-16 w-16 items-center justify-center rounded-full bg-muted text-xl font-bold text-primary"
                >
                  {profile.name.charAt(0).toUpperCase()}
                </span>
              )}
              <p className="font-medium">{profile.name}</p>
              {profile.role && <p className="text-sm text-primary">{profile.role}</p>}
              {profile.headline && <p className="text-xs text-muted-foreground">{profile.headline}</p>}
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}
