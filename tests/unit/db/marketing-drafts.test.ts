/**
 * Unit tests de las queries de borradores (marketing_section_drafts + marketing_pages.draft_started_at)
 * con db mockeado. Cubre: hasDraft (borrador vacío ≠ sin borrador), initDraftFromLive (uuids live
 * reutilizados), upsert/delete/reorder/draftSectionIds, clearDraft (con/sin tx), promoteDraft
 * (UPDATE in-place preserva uuids live + INSERT nuevos + DELETE saneo + rollback), discardDraft.
 * @jest-environment node
 */
jest.mock("@/lib/db", () => {
  const makeChain = () => {
    const c: any = {};
    c.__value = [];
    c.__returning = [];
    for (const m of ["from", "where", "orderBy", "set", "values", "for", "onConflictDoNothing"]) {
      c[m] = jest.fn(() => c);
    }
    c.returning = jest.fn(() => Promise.resolve(c.__returning));
    c.then = (res: any, rej: any) => Promise.resolve(c.__value).then(res, rej);
    return c;
  };

  const selectQueue: any[] = [];
  const newSelect = () => {
    const c = makeChain();
    c.__value = selectQueue.length > 0 ? selectQueue.shift() : [];
    return c;
  };

  const newExec = () => {
    const chains = { insert: makeChain(), update: makeChain(), delete: makeChain() };
    return {
      select: jest.fn(() => newSelect()),
      insert: jest.fn(() => chains.insert),
      update: jest.fn(() => chains.update),
      delete: jest.fn(() => chains.delete),
      chains,
    };
  };

  const dbExec = newExec();
  const txExec = newExec();

  return {
    db: {
      ...dbExec,
      transaction: jest.fn(async (cb: any) => cb(txExec)),
      __push: (rows: any) => selectQueue.push(rows),
      __reset: () => {
        selectQueue.length = 0;
      },
      __db: dbExec,
      __tx: txExec,
    },
  };
});

import { db } from "@/lib/db";
import {
  hasDraft,
  initDraftFromLive,
  listDraftSections,
  upsertDraftSection,
  deleteDraftSection,
  reorderDraftSections,
  draftSectionIdsBelongToPage,
  clearDraft,
  promoteDraft,
  discardDraft,
} from "@/lib/db/queries/marketing/drafts";

const anyDb = db as any;
const dbx = anyDb.__db;
const txx = anyDb.__tx;

const push = (rows: any[]) => anyDb.__push(rows);
const setReturning = (chain: any, rows: any[]) => {
  chain.__returning = rows;
};

beforeEach(() => {
  jest.clearAllMocks();
  anyDb.__reset();
  for (const ex of [dbx, txx]) {
    for (const name of ["insert", "update", "delete"]) {
      ex.chains[name].__value = [];
      ex.chains[name].__returning = [];
    }
  }
});

describe("hasDraft", () => {
  it("es true con draftStartedAt seteado aunque el borrador tenga 0 filas (borrador vacío ≠ sin borrador)", async () => {
    push([{ draftStartedAt: new Date("2026-10-31T10:00:00Z") }]);
    expect(await hasDraft("p1")).toBe(true);
    expect(db.select).toHaveBeenCalledTimes(1); // consulta SOLO la página, no las filas
  });

  it("es false cuando draftStartedAt es null", async () => {
    push([{ draftStartedAt: null }]);
    expect(await hasDraft("p1")).toBe(false);
  });

  it("es false si la página no existe", async () => {
    push([]);
    expect(await hasDraft("missing")).toBe(false);
  });
});

describe("initDraftFromLive", () => {
  const live = [
    { id: "u1", pageId: "p1", blockType: "hero", config: { x: 1 }, sortOrder: 0, createdAt: new Date("2026-01-01"), updatedAt: new Date("2026-01-02") },
    { id: "u2", pageId: "p1", blockType: "faq", config: { y: 2 }, sortOrder: 1024, createdAt: new Date("2026-01-03"), updatedAt: new Date("2026-01-04") },
  ];

  it("clona reutilizando los uuids live como id (id-equality) y marcando sectionId = uuid live", async () => {
    push(live);
    const n = await initDraftFromLive("p1");

    expect(n).toBe(2);
    const rows = dbx.chains.insert.values.mock.calls[0][0];
    expect(rows).toEqual([
      expect.objectContaining({ id: "u1", pageId: "p1", sectionId: "u1", blockType: "hero", config: { x: 1 }, sortOrder: 0, createdAt: live[0].createdAt }),
      expect.objectContaining({ id: "u2", pageId: "p1", sectionId: "u2", blockType: "faq", config: { y: 2 }, sortOrder: 1024 }),
    ]);
  });

  it("setea draft_started_at en la página (estado, no filas) y usa onConflictDoNothing (idempotencia)", async () => {
    push(live);
    await initDraftFromLive("p1");

    const pageSet = dbx.chains.update.set.mock.calls[0][0];
    expect(pageSet.draftStartedAt).toBeInstanceOf(Date);
    expect(dbx.chains.insert.onConflictDoNothing).toHaveBeenCalled();
  });

  it("con 0 secciones live no inserta pero igual setea draftStartedAt (borrador vacío válido)", async () => {
    push([]);
    const n = await initDraftFromLive("p1");

    expect(n).toBe(0);
    expect(dbx.chains.insert.values).not.toHaveBeenCalled();
    expect(dbx.chains.update.set.mock.calls[0][0].draftStartedAt).toBeInstanceOf(Date);
  });
});

describe("upsertDraftSection / deleteDraftSection", () => {
  it("sin id inserta sección nueva con uuid nuevo y sectionId null (solo-draft)", async () => {
    const row = { id: "new-uuid", pageId: "p1", sectionId: null };
    setReturning(dbx.chains.insert, [row]);

    const result = await upsertDraftSection("p1", { blockType: "hero", config: {}, sortOrder: 0 });

    expect(result).toEqual(row);
    const values = dbx.chains.insert.values.mock.calls[0][0];
    expect(values).toEqual(expect.objectContaining({ pageId: "p1", sectionId: null, blockType: "hero" }));
    expect(dbx.chains.update.where).not.toHaveBeenCalled(); // sin id → no intenta UPDATE
  });

  it("con id existente actualiza in-place sin insertar (preserva el id)", async () => {
    const row = { id: "u1", pageId: "p1" };
    setReturning(dbx.chains.update, [row]);

    const result = await upsertDraftSection("p1", { id: "u1", blockType: "faq", config: { a: 1 }, sortOrder: 1024 });

    expect(result).toEqual(row);
    expect(dbx.chains.update.set.mock.calls[0][0]).toEqual(
      expect.objectContaining({ blockType: "faq", config: { a: 1 }, sortOrder: 1024 })
    );
    expect(dbx.chains.insert.values).not.toHaveBeenCalled();
  });

  it("con id inexistente cae al INSERT con ese id (upsert real)", async () => {
    setReturning(dbx.chains.update, []);
    setReturning(dbx.chains.insert, [{ id: "given", pageId: "p1" }]);

    const result = await upsertDraftSection("p1", { id: "given", blockType: "hero", config: {}, sortOrder: 0 });

    expect(result).toEqual({ id: "given", pageId: "p1" });
    expect(dbx.chains.insert.values.mock.calls[0][0].id).toBe("given");
  });

  it("deleteDraftSection delega el delete con scope de página y devuelve la fila", async () => {
    setReturning(dbx.chains.delete, [{ id: "u1", pageId: "p1" }]);
    const row = await deleteDraftSection("p1", "u1");
    expect(row).toEqual({ id: "u1", pageId: "p1" });
    expect(dbx.chains.delete.where).toHaveBeenCalled();
  });
});

describe("reorderDraftSections / draftSectionIdsBelongToPage", () => {
  it("emite 1 UPDATE por id válido con paso 1024 y descarta ids ajenos", async () => {
    push([{ id: "a" }, { id: "b" }]);
    await reorderDraftSections("p1", ["a", "b", "x"]);

    expect(dbx.update).toHaveBeenCalledTimes(2); // 1 UPDATE por id válido
    expect(dbx.chains.update.set.mock.calls.map((c: any[]) => c[0].sortOrder)).toEqual([0, 1024]);
  });

  it("sin ids válidos no hace updates", async () => {
    push([{ id: "a" }]);
    await reorderDraftSections("p1", ["zzz"]);
    expect(dbx.chains.update.set).not.toHaveBeenCalled();
  });

  it("draftSectionIdsBelongToPage retorna solo ids del borrador de la página", async () => {
    push([{ id: "a" }]);
    const set = await draftSectionIdsBelongToPage("p1", ["a", "b"]);
    expect(set.has("a")).toBe(true);
    expect(set.has("b")).toBe(false);
  });

  it("listDraftSections lista el borrador de la página ordenado por sortOrder", async () => {
    push([{ id: "a", sortOrder: 0 }, { id: "b", sortOrder: 1024 }]);
    const rows = await listDraftSections("p1");
    expect(rows).toHaveLength(2);
    expect(db.select).toHaveBeenCalledTimes(1);
  });
});

describe("clearDraft", () => {
  it("con tx la ejecuta sobre esa tx (D4: dentro de la tx de cambio de status) y no sobre db", async () => {
    const tx = txx;
    await clearDraft("p1", tx);

    expect(tx.delete).toHaveBeenCalled();
    expect(tx.chains.update.set.mock.calls[0][0]).toEqual(
      expect.objectContaining({ draftStartedAt: null })
    );
    expect(db.transaction).not.toHaveBeenCalled(); // ya corre en la tx del caller
    expect(dbx.delete).not.toHaveBeenCalled();
    expect(dbx.update).not.toHaveBeenCalled();
  });

  it("sin tx corre dentro de db.transaction", async () => {
    await clearDraft("p1");

    expect(db.transaction).toHaveBeenCalledTimes(1); // delega todo a la tx
    expect(txx.delete).toHaveBeenCalled();           // el trabajo corre sobre el tx del callback
    expect(dbx.delete).not.toHaveBeenCalled();
    expect(txx.chains.update.set.mock.calls[0][0].draftStartedAt).toBeNull();
  });
});

describe("promoteDraft", () => {
  const pageRow = (draftStartedAt: Date | null) => [{ id: "p1", slug: "home", draftStartedAt }];
  const draftsRows = [
    { id: "s1", pageId: "p1", sectionId: "s1", blockType: "hero", config: { a: 1 }, sortOrder: 0 },
    { id: "s9", pageId: "p1", sectionId: null, blockType: "cta_banner", config: { b: 2 }, sortOrder: 2048 },
  ];
  const liveRows = [
    { id: "s1", pageId: "p1", blockType: "hero", config: { old: 1 }, sortOrder: 0 },
    { id: "s2", pageId: "p1", blockType: "faq", config: {}, sortOrder: 1024 },
  ];

  it("sin borrador es no-op idempotente: no toca nada y devuelve stats en cero", async () => {
    push(pageRow(null));

    const result = await promoteDraft("p1");

    expect(result).toEqual({ promoted: false, stats: { updated: 0, created: 0, removed: 0 } });
    expect(txx.delete).not.toHaveBeenCalled();
    expect(txx.update).not.toHaveBeenCalled();
    expect(txx.insert).not.toHaveBeenCalled();
  });

  it("UPDATE in-place preserva uuids live, INSERT las nuevas, DELETE las ausentes y sanea el borrador", async () => {
    push(pageRow(new Date("2026-10-31T10:00:00Z"))); // 1) page (lock for update)
    push(draftsRows);                                 // 2) drafts
    push(liveRows);                                   // 3) live

    const result = await promoteDraft("p1");

    expect(result.promoted).toBe(true);
    expect(result.stats).toEqual({ updated: 1, created: 1, removed: 1 });

    // 4) UPDATE in-place de s1 con el contenido del borrador (el uuid live NO cambia)
    const sectionSet = txx.chains.update.set.mock.calls[0][0];
    expect(sectionSet).toEqual(expect.objectContaining({ blockType: "hero", config: { a: 1 }, sortOrder: 0 }));

    // 5) sección nueva del borrador → INSERT live con uuid NUEVO (no reutiliza el id draft)
    const inserted = txx.chains.insert.values.mock.calls[0][0];
    expect(inserted).toEqual(expect.objectContaining({ pageId: "p1", blockType: "cta_banner", config: { b: 2 }, sortOrder: 2048 }));
    expect(inserted.id).toEqual(expect.any(String));
    expect(inserted.id).not.toBe("s9");

    // 6/7) deletes: live ausente (s2) + borrador completo → 2 deletes
    expect(txx.delete).toHaveBeenCalledTimes(2);

    // 8) saneo del estado de página en la MISMA tx
    const pageSet = txx.chains.update.set.mock.calls[1][0];
    expect(pageSet).toEqual(expect.objectContaining({ draftStartedAt: null }));
    expect(db.transaction).toHaveBeenCalledTimes(1);
  });

  it("si un paso de la tx lanza, el error se propaga (rollback: saneo no ejecutado → borrador intacto)", async () => {
    push(pageRow(new Date()));
    push(draftsRows);
    push(liveRows);
    txx.update.mockImplementationOnce(() => {
      throw new Error("boom");
    });

    await expect(promoteDraft("p1")).rejects.toThrow("boom");
    expect(txx.delete).not.toHaveBeenCalled(); // paso 6/7 no corrió → borrador y estado intactos
  });
});

describe("discardDraft", () => {
  it("sin borrador devuelve false y no borra nada (idempotente)", async () => {
    push([{ id: "p1", draftStartedAt: null }]);
    expect(await discardDraft("p1")).toBe(false);
    expect(txx.delete).not.toHaveBeenCalled();
    expect(txx.update).not.toHaveBeenCalled();
  });

  it("con borrador borra solo las filas draft y limpia draftStartedAt sin tocar live", async () => {
    push([{ id: "p1", draftStartedAt: new Date() }]);
    expect(await discardDraft("p1")).toBe(true);

    expect(txx.delete).toHaveBeenCalledTimes(1); // solo marketing_section_drafts
    expect(txx.chains.update.set.mock.calls[0][0]).toEqual(
      expect.objectContaining({ draftStartedAt: null })
    );
    expect(txx.insert).not.toHaveBeenCalled(); // el live no se toca en ningún paso
  });
});
