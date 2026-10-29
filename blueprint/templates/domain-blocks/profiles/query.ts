/**
 * Domain cache: patrón de lib/marketing/cache.ts portado a un dominio propio.
 * Query pura + unstable_cache con tag propio (domain:profiles) + safeProfiles
 * que traga errores de DB → [] (el block renderiza empty-state, nunca 500).
 */
import { unstable_cache } from "next/cache";
import { asc, eq } from "drizzle-orm";

import { db } from "@/lib/db";
import { domainProfiles } from "@/lib/db/schema";

export const DOMAIN_CACHE_TTL = 300;

export const DOMAIN_CACHE_TAGS = {
  profiles: "domain:profiles",
} as const;

const clampLimit = (limit: number) => Math.min(Math.max(limit, 1), 24);

/** Query pura: perfiles publicados ordenados por sortOrder asc. */
export async function listPublishedProfiles({ limit = 6 }: { limit?: number } = {}) {
  return db
    .select()
    .from(domainProfiles)
    .where(eq(domainProfiles.published, true))
    .orderBy(asc(domainProfiles.sortOrder))
    .limit(clampLimit(limit));
}

/** Perfiles publicados cacheados (tag propio + TTL fallback 300s). */
export function getCachedProfiles(limit = 6) {
  return unstable_cache(
    async () => listPublishedProfiles({ limit }),
    ["domain-profiles", String(limit)],
    { tags: [DOMAIN_CACHE_TAGS.profiles], revalidate: DOMAIN_CACHE_TTL }
  )();
}

/** Igual que getCachedProfiles pero nunca lanza: errores de DB → []. */
export async function safeProfiles({
  limit = 6,
}: {
  limit?: number;
} = {}): Promise<Awaited<ReturnType<typeof listPublishedProfiles>>> {
  try {
    return await getCachedProfiles(limit);
  } catch {
    return [];
  }
}
