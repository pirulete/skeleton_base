import { randomUUID } from "crypto";
import { db } from "@/lib/db";
import { and, asc, eq, inArray, notInArray } from "drizzle-orm";
import { marketingPages, marketingSectionDrafts, marketingSections } from "@/lib/db/schema";

export type MarketingSectionDraft = typeof marketingSectionDrafts.$inferSelect;
export type MarketingSectionDraftInsert = typeof marketingSectionDrafts.$inferInsert;
export type DraftSectionInput = {
  id?: string;
  blockType: MarketingSectionDraft["blockType"];
  config: MarketingSectionDraft["config"];
  sortOrder: number;
  sectionId?: string | null;
};

// Ejecutable compatible: db o tx de db.transaction (auto-init/clear dentro de la tx del caller).
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type DbLike = typeof db | Tx;

export type PromoteStats = { updated: number; created: number; removed: number };
export type PromoteResult = { promoted: boolean; stats: PromoteStats };



/**
 * Estado de borrador de la PÁGINA (technical-design §1.2): `draft_started_at IS NOT NULL`.
 * A diferencia de EXISTS sobre las filas, es resistente a "borrar todas las
 * secciones del borrador" (borrador vacío ≠ sin borrador).
 */
export async function hasDraft(pageId: string, tx?: DbLike): Promise<boolean> {
  const exec = tx ?? db;
  const rows = await exec
    .select({ draftStartedAt: marketingPages.draftStartedAt })
    .from(marketingPages)
    .where(eq(marketingPages.id, pageId));
  return rows.length > 0 && Boolean(rows[0].draftStartedAt);
}

/**
 * Clona las secciones live → borrador REUTILIZANDO el uuid live como `id` de la
 * fila draft (id-equality, technical-design §1.1) y marcando `sectionId` = uuid
 * live (identidad). Setea `marketing_pages.draft_started_at`. Idempotente
 * (onConflictDoNothing): dos auto-inits concurrentes no revientan el UNIQUE
 * (page_id, section_id). Devuelve la cantidad de secciones copiadas.
 */
export async function initDraftFromLive(pageId: string, tx?: DbLike): Promise<number> {
  const exec = tx ?? db;
  const live = await exec
    .select()
    .from(marketingSections)
    .where(eq(marketingSections.pageId, pageId))
    .orderBy(asc(marketingSections.sortOrder), asc(marketingSections.createdAt), asc(marketingSections.id));

  if (live.length > 0) {
    await exec
      .insert(marketingSectionDrafts)
      .values(
        live.map((s) => ({
          id: s.id, // MISMO uuid que la sección live (tablas distintas → sin conflicto de PK)
          pageId,
          sectionId: s.id,
          blockType: s.blockType,
          config: s.config,
          sortOrder: s.sortOrder,
          createdAt: s.createdAt,
          updatedAt: new Date(),
        }))
      )
      .onConflictDoNothing();
  }

  // Estado de página: se setea aunque el borrador quede vacío (§1.2).
  await exec
    .update(marketingPages)
    .set({ draftStartedAt: new Date(), updatedAt: new Date() })
    .where(eq(marketingPages.id, pageId));

  return live.length;
}

export async function listDraftSections(pageId: string, tx?: DbLike): Promise<MarketingSectionDraft[]> {
  const exec = tx ?? db;
  return await exec
    .select()
    .from(marketingSectionDrafts)
    .where(eq(marketingSectionDrafts.pageId, pageId))
    .orderBy(asc(marketingSectionDrafts.sortOrder), asc(marketingSectionDrafts.createdAt), asc(marketingSectionDrafts.id));
}

/**
 * Resuelve una fila draft con scope de página: 404 de PATCH/DELETE (una sección
 * nueva solo-draft NO existe en live) y pre-validación de `upsertDraftSection` —
 * su semántica upsert INSERTaría un id obsoleto en vez de devolver 404.
 */
export async function getDraftSectionById(
  pageId: string,
  sectionId: string,
  tx?: DbLike
): Promise<MarketingSectionDraft | undefined> {
  const exec = tx ?? db;
  const [row] = await exec
    .select()
    .from(marketingSectionDrafts)
    .where(and(eq(marketingSectionDrafts.id, sectionId), eq(marketingSectionDrafts.pageId, pageId)));
  return row;
}

/**
 * Upsert de una fila draft con scope de página.
 * Con `id`: UPDATE in-place (si no matchea, INSERT con ese id → upsert real).
 * Sin `id`: INSERT de sección NUEVA del borrador (`sectionId = null` → en el
 * promote se inserta como fila live con uuid nuevo).
 * NO setea `draft_started_at`: el auto-init transaccional es responsabilidad del
 * caller (technical-design §2), para no mezclar estado de página con mutación de filas.
 */
export async function upsertDraftSection(pageId: string, data: DraftSectionInput, tx?: DbLike) {
  const exec = tx ?? db;
  if (data.id) {
    const [updated] = await exec
      .update(marketingSectionDrafts)
      .set({ blockType: data.blockType, config: data.config, sortOrder: data.sortOrder, updatedAt: new Date() })
      .where(and(eq(marketingSectionDrafts.id, data.id), eq(marketingSectionDrafts.pageId, pageId)))
      .returning();
    if (updated) return updated;
  }

  const [row] = await exec
    .insert(marketingSectionDrafts)
    .values({
      id: data.id ?? randomUUID(),
      pageId,
      sectionId: data.sectionId ?? null,
      blockType: data.blockType,
      config: data.config,
      sortOrder: data.sortOrder,
    })
    .returning();
  return row;
}

export async function deleteDraftSection(pageId: string, sectionId: string, tx?: DbLike) {
  const exec = tx ?? db;
  const [row] = await exec
    .delete(marketingSectionDrafts)
    .where(and(eq(marketingSectionDrafts.id, sectionId), eq(marketingSectionDrafts.pageId, pageId)))
    .returning();
  return row;
}

// Reordena el borrador en un solo batch UPDATE (misma convención que
// reorderSections: sortOrders derivados de la posición con paso 1024).
export async function reorderDraftSections(pageId: string, sectionIds: string[], tx?: DbLike) {
  const exec = tx ?? db;
  const step = 1024;
  const current = await listDraftSections(pageId, exec);
  const knownIds = new Set(current.map((s) => s.id));

  const valid = sectionIds.filter((id) => knownIds.has(id));
  if (valid.length === 0) return [];

  const updates = valid.map((id, index) =>
    exec
      .update(marketingSectionDrafts)
      .set({ sortOrder: index * step, updatedAt: new Date() })
      .where(and(eq(marketingSectionDrafts.id, id), eq(marketingSectionDrafts.pageId, pageId)))
      .returning()
  );

  const results = await Promise.all(updates);
  return results.map(([row]) => row);
}

// Para validar el orden recibido en reorder (todos los ids deben pertenecer al borrador de la página)
export async function draftSectionIdsBelongToPage(
  pageId: string,
  sectionIds: string[],
  tx?: DbLike
): Promise<Set<string>> {
  if (sectionIds.length === 0) return new Set();
  const exec = tx ?? db;
  const rows = await exec
    .select({ id: marketingSectionDrafts.id })
    .from(marketingSectionDrafts)
    .where(and(eq(marketingSectionDrafts.pageId, pageId), inArray(marketingSectionDrafts.id, sectionIds)));
  return new Set(rows.map((r) => r.id));
}

// Borra el borrador y limpia el estado de página. Acepta tx opcional para que
// D4 (status→draft) lo ejecute DENTRO de la tx del cambio de status (technical-design §2).
async function clearDraftTx(tx: DbLike, pageId: string) {
  await tx.delete(marketingSectionDrafts).where(eq(marketingSectionDrafts.pageId, pageId));
  await tx
    .update(marketingPages)
    .set({ draftStartedAt: null, updatedAt: new Date() })
    .where(eq(marketingPages.id, pageId));
}

export async function clearDraft(pageId: string, tx?: DbLike) {
  if (tx) return await clearDraftTx(tx, pageId);
  await db.transaction(async (t) => clearDraftTx(t, pageId));
}

/**
 * Promote atómico (technical-design §1.5): borrador → live en UNA transacción.
 * 1) lock de fila (for("update")) serializa publishes concurrentes (§1.7)
 * 2) sin borrador → no-op idempotente
 * 3) UPDATE in-place de las filas live mapeadas → uuids live PRESERVADOS (§1.1)
 * 4) secciones nuevas del borrador → INSERT live con uuid nuevo
 * 5) live sin contraparte en el borrador → DELETE
 * 6) saneo: borra el borrador y limpia draft_started_at
 * Cualquier fallo en 1-6 → rollback total: pública byte-igual y borrador intacto.
 * Invariante anti-deadlock (§1.7): locks en orden estricto página → drafts → sections.
 */
export async function promoteDraft(pageId: string): Promise<PromoteResult> {
  return await db.transaction(async (tx): Promise<PromoteResult> => {
    const [page] = await tx
      .select()
      .from(marketingPages)
      .where(eq(marketingPages.id, pageId))
      .for("update");
    if (!page || !page.draftStartedAt) return { promoted: false, stats: { updated: 0, created: 0, removed: 0 } };

    const drafts = await tx
      .select()
      .from(marketingSectionDrafts)
      .where(eq(marketingSectionDrafts.pageId, pageId))
      .orderBy(asc(marketingSectionDrafts.sortOrder), asc(marketingSectionDrafts.createdAt), asc(marketingSectionDrafts.id));
    const live = await tx
      .select()
      .from(marketingSections)
      .where(eq(marketingSections.pageId, pageId))
      .orderBy(asc(marketingSections.sortOrder), asc(marketingSections.createdAt), asc(marketingSections.id));

    const stats: PromoteStats = { updated: 0, created: 0, removed: 0 };
    const keepLiveIds: string[] = [];

    // 3) upsert in-place: el uuid live nunca cambia (§1.1)
    for (const d of drafts) {
      if (d.sectionId !== null) {
        await tx
          .update(marketingSections)
          .set({ blockType: d.blockType, config: d.config, sortOrder: d.sortOrder, updatedAt: new Date() })
          .where(and(eq(marketingSections.id, d.sectionId), eq(marketingSections.pageId, pageId)));
        keepLiveIds.push(d.sectionId);
        stats.updated++;
      } else {
        const newId = randomUUID();
        await tx.insert(marketingSections).values({
          id: newId,
          pageId,
          blockType: d.blockType,
          config: d.config,
          sortOrder: d.sortOrder,
        });
        keepLiveIds.push(newId);
        stats.created++;
      }
    }

    // 4) secciones live que ya no existen en el borrador → DELETE (orden post-upserts,
    // sin violación UNIQUE transitoria: no hay constraint (pageId, sortOrder) en live)
    const keep = new Set(keepLiveIds);
    stats.removed = live.filter((s) => !keep.has(s.id)).length;
    if (stats.removed > 0) {
      await tx
        .delete(marketingSections)
        .where(
          keepLiveIds.length > 0
            ? and(eq(marketingSections.pageId, pageId), notInArray(marketingSections.id, keepLiveIds))
            : eq(marketingSections.pageId, pageId)
        );
    }

    // 5) saneo del borrador + estado de página
    await tx.delete(marketingSectionDrafts).where(eq(marketingSectionDrafts.pageId, pageId));
    await tx
      .update(marketingPages)
      .set({ draftStartedAt: null, updatedAt: new Date() })
      .where(eq(marketingPages.id, pageId));

    return { promoted: true, stats };
  });
}

/**
 * Descartar (technical-design §3): borra el borrador y limpia el estado; el
 * live NO se toca en ningún paso → byte-igual por construcción.
 * Devuelve false si no había borrador (idempotente).
 */
export async function discardDraft(pageId: string): Promise<boolean> {
  return await db.transaction(async (tx) => {
    const [page] = await tx
      .select()
      .from(marketingPages)
      .where(eq(marketingPages.id, pageId))
      .for("update");
    if (!page || !page.draftStartedAt) return false;

    await clearDraftTx(tx, pageId);
    return true;
  });
}
