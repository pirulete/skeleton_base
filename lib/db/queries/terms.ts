import { db } from "@/lib/db";
import { termsVersions, userTermsAcceptance, users } from "@/lib/db/schema";
import { eq, desc, count, and, sql } from "drizzle-orm";

export async function getCurrentTermsVersion() {
  return await db.query.termsVersions.findFirst({
    where: eq(termsVersions.isCurrent, 1),
    orderBy: desc(termsVersions.versionNumber),
  });
}

function findCurrentAcceptance(userId: string, termsVersionId: string) {
  return db.query.userTermsAcceptance.findFirst({
    where: and(
      eq(userTermsAcceptance.userId, userId),
      eq(userTermsAcceptance.termsVersionId, termsVersionId),
    ),
    columns: { id: true },
  });
}

export async function hasUserAcceptedCurrentTerms(userId: string): Promise<boolean> {
  const current = await getCurrentTermsVersion();
  if (!current) return true;

  return !!(await findCurrentAcceptance(userId, current.id));
}

/**
 * Indica si un usuario ACTIVE debe aceptar la versión current+blocking de T&C.
 * Graceful degradation: si la tabla terms_versions no está migrada o la query
 * falla, retorna false (no rompe login).
 */
export async function requiresTermsAcceptance(userId: string): Promise<boolean> {
  try {
    const current = await getCurrentTermsVersion();
    if (!current) return false;

    const accepted = await findCurrentAcceptance(userId, current.id);
    return !accepted;
  } catch {
    return false;
  }
}

export async function acceptTermsVersion(
  userId: string,
  termsVersionId: string,
  ipAddress?: string,
  userAgent?: string,
) {
  const existing = await db.query.userTermsAcceptance.findFirst({
    where: and(
      eq(userTermsAcceptance.userId, userId),
      eq(userTermsAcceptance.termsVersionId, termsVersionId),
    ),
  });

  if (existing) return existing;

  const [acceptance] = await db.insert(userTermsAcceptance).values({
    userId,
    termsVersionId,
    ipAddress,
    userAgent,
  }).returning();

  return acceptance;
}

export async function createTermsVersion(data: {
  title: string;
  content: string;
  summary?: string;
  isBlocking?: number;
  createdBy: string;
}) {
  const maxVersion = await db.select({ max: sql<number>`coalesce(max(version_number), 0)` })
    .from(termsVersions);

  const nextVersion = (maxVersion[0]?.max ?? 0) + 1;

  const [version] = await db.insert(termsVersions).values({
    versionNumber: nextVersion,
    ...data,
  }).returning();

  return version;
}

export async function publishTermsVersion(versionId: string) {
  return await db.transaction(async (tx) => {
    await tx.update(termsVersions)
      .set({ isCurrent: 0 })
      .where(eq(termsVersions.isCurrent, 1));

    const [published] = await tx.update(termsVersions)
      .set({
        isCurrent: 1,
        publishedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(termsVersions.id, versionId))
      .returning();

    return published;
  });
}

export async function getTermsVersionsWithCounts() {
  const versions = await db.query.termsVersions.findMany({
    orderBy: desc(termsVersions.versionNumber),
    with: {
      creator: {
        columns: { firstName: true, lastName: true },
      },
    },
  });

  const counts = await db
    .select({
      termsVersionId: userTermsAcceptance.termsVersionId,
      count: count(),
    })
    .from(userTermsAcceptance)
    .groupBy(userTermsAcceptance.termsVersionId);

  const countMap = new Map(counts.map((c) => [c.termsVersionId, c.count]));

  return versions.map((v) => ({
    ...v,
    acceptanceCount: countMap.get(v.id) ?? 0,
  }));
}

/** Versión por id (admin edit/404); undefined si no existe. */
export async function getTermsVersionById(id: string) {
  return db.query.termsVersions.findFirst({
    where: eq(termsVersions.id, id),
  });
}

/**
 * Patch parcial de una versión (Drizzle ignora `undefined`).
 * El guard draft-only (409 ALREADY_PUBLISHED) vive en la route, no aquí.
 */
export async function updateTermsVersion(
  id: string,
  data: {
    title?: string;
    content?: string;
    summary?: string | null;
    isBlocking?: number;
  },
) {
  const [updated] = await db
    .update(termsVersions)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(termsVersions.id, id))
    .returning();

  return updated;
}

export type TermAcceptanceWithUser = {
  id: string;
  userId: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  ipAddress: string | null;
  acceptedAt: Date;
};

/**
 * Aceptantes de una versión (dialog admin) — join aditivo a users para
 * email/nombre (patrón O4 de audit, sin migración); total para paginado.
 */
export async function getAcceptancesByVersion(
  versionId: string,
  limit = 20,
  offset = 0,
): Promise<{ acceptances: TermAcceptanceWithUser[]; total: number }> {
  const take = Math.min(100, Math.max(1, limit));
  const skip = Math.max(0, offset);
  const where = eq(userTermsAcceptance.termsVersionId, versionId);

  const acceptances = await db
    .select({
      id: userTermsAcceptance.id,
      userId: userTermsAcceptance.userId,
      email: users.email,
      firstName: users.firstName,
      lastName: users.lastName,
      ipAddress: userTermsAcceptance.ipAddress,
      acceptedAt: userTermsAcceptance.acceptedAt,
    })
    .from(userTermsAcceptance)
    .leftJoin(users, eq(userTermsAcceptance.userId, users.id))
    .where(where)
    .orderBy(desc(userTermsAcceptance.acceptedAt))
    .limit(take)
    .offset(skip);

  const [{ count: total }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(userTermsAcceptance)
    .where(where);

  return { acceptances, total };
}
