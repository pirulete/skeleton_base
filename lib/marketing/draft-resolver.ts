/**
 * Resolvedor de destino de mutaciones de secciones (technical-design §1.4/§1.7).
 *
 * Modos (resolveSectionsTarget):
 *  - `status === "draft"` → live (camino actual byte-igual);
 *  - `published` sin borrador → live + autoInit (1ª mutación clona live→draft en la MISMA tx);
 *  - `published` con borrador → draft.
 *
 * Invariante anti-deadlock (§1.7): toda tx que toque drafts lockea la página
 * `FOR UPDATE` PRIMERO (mismo orden que `promoteDraft`). O1: el auto-init lockea
 * la página al INICIO de la tx, no al final (fix vs publish concurrente heredado
 * del cavour). La auditoría NUNCA participa en la tx — emisión post-commit (§1.8).
 */
import { db } from "@/lib/db";
import { eq } from "drizzle-orm";
import { marketingPages } from "@/lib/db/schema";
import { auditCreate, type AuditContext } from "@/lib/audit/helpers";
import { initDraftFromLive } from "@/lib/db/queries/marketing/drafts";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

type PageLike = { id: string; status: "draft" | "published" };

export type DraftTarget = { mode: "live"; autoInit?: true } | { mode: "draft" };

/** Decide el modo de la mutación de secciones según estado de página y borrador. */
export function resolveSectionsTarget(page: PageLike, draftExists: boolean): DraftTarget {
  if (page.status === "draft") return { mode: "live" };
  return draftExists ? { mode: "draft" } : { mode: "live", autoInit: true };
}

export type DraftMutationResult<T> = {
  result: T;
  /** true ⇔ la escritura cayó en borrador (el caller NO revalida; §1.6). */
  draft: boolean;
  /** Secciones clonadas por el auto-init (0 si no hubo auto-init). */
  autoInitSections: number;
};

/**
 * Ejecuta la mutación en el modo que corresponde:
 * - live puro → `ops.live()` fuera de tx (byte-igual al camino actual);
 * - auto-init o draft → UNA tx: lock de página FOR UPDATE primero (O1) →
 *   clone si autoInit → `ops.draft(tx)`.
 * `draft === false` ⇔ el caller debe revalidar (única regla de revalidación, §1.6).
 */
export async function runDraftMutation<T>(
  page: PageLike,
  target: DraftTarget,
  ops: { live: () => Promise<T>; draft: (tx: Tx) => Promise<T> }
): Promise<DraftMutationResult<T>> {
  const autoInit = target.mode === "live" && target.autoInit === true;
  if (target.mode === "live" && !autoInit) {
    return { result: await ops.live(), draft: false, autoInitSections: 0 };
  }

  return await db.transaction(async (tx) => {
    let autoInitSections = 0;
    if (autoInit) {
      // O1: lock de página PRIMERO de la tx — serializa contra promoteDraft (§1.7).
      const [locked] = await tx
        .select({ id: marketingPages.id })
        .from(marketingPages)
        .where(eq(marketingPages.id, page.id))
        .for("update");
      if (!locked) throw new Error(`Página ${page.id} inexistente durante auto-init`);
      autoInitSections = await initDraftFromLive(page.id, tx);
    }
    const result = await ops.draft(tx);
    return { result, draft: true, autoInitSections };
  });
}

/**
 * Audit post-commit del auto-create del borrador (auth-impact §3): entidad
 * `marketing_page_draft`, newValues `{ sectionCount }`, metadata
 * `{ action: 'draft_auto_created', draft: true }`. Nunca lanza: el commit ya
 * ocurrió — fallar la request sería peor que perder el audit.
 */
export async function auditDraftAutoCreate(
  pageId: string,
  sectionCount: number,
  ctx: AuditContext
): Promise<void> {
  try {
    await auditCreate(
      "marketing_page_draft",
      pageId,
      { sectionCount },
      { ...ctx, metadata: { action: "draft_auto_created", draft: true, ...ctx.metadata } }
    );
  } catch (error) {
    console.error("[draft-resolver] auditDraftAutoCreate falló (post-commit):", error);
  }
}
