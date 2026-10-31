/**
 * Unit tests del resolvedor de borradores (lib/marketing/draft-resolver.ts):
 * modos (draft→live; published sin borrador→live+autoInit; published con borrador→draft),
 * regla de revalidación (`draft === false` ⇔ caller revalida), O1 (auto-init lockea
 * la página FOR UPDATE como PRIMERA statement de la tx, antes de tocar drafts) y
 * auditDraftAutoCreate post-commit (nunca lanza).
 * @jest-environment node
 */
jest.mock("@/lib/db", () => {
  const tx = {
    select: jest.fn(() => chain),
    insert: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };
  const chain: any = {};
  for (const m of ["from", "where", "for"]) chain[m] = jest.fn(() => chain);
  chain.then = (res: any, rej: any) => Promise.resolve([{ id: "p1" }]).then(res, rej);

  return {
    db: {
      transaction: jest.fn(async (cb: any) => cb(tx)),
      __tx: tx,
      __chain: chain,
    },
  };
});

jest.mock("@/lib/db/queries/marketing/drafts", () => ({
  initDraftFromLive: jest.fn(async () => 2),
}));

jest.mock("@/lib/audit/helpers", () => ({
  auditCreate: jest.fn(async () => undefined),
}));

import { db } from "@/lib/db";
import { initDraftFromLive } from "@/lib/db/queries/marketing/drafts";
import { auditCreate } from "@/lib/audit/helpers";
import {
  auditDraftAutoCreate,
  resolveSectionsTarget,
  runDraftMutation,
} from "@/lib/marketing/draft-resolver";

const anyDb = db as any;
const tx = anyDb.__tx;
const chain = anyDb.__chain;

const ops = () => ({
  live: jest.fn(async () => "LIVE"),
  draft: jest.fn(async () => "DRAFT"),
});

beforeEach(() => {
  jest.clearAllMocks();
  chain.from.mockClear();
  chain.where.mockClear();
  chain.for.mockClear();
});

describe("resolveSectionsTarget", () => {
  it("status draft → live puro (camino byte-igual, sin autoInit)", () => {
    expect(resolveSectionsTarget({ id: "p1", status: "draft" }, false)).toEqual({ mode: "live" });
    // Un draftStartedAt huérfano en una página draft no cambia el destino
    expect(resolveSectionsTarget({ id: "p1", status: "draft" }, true)).toEqual({ mode: "live" });
  });

  it("published sin borrador → live + autoInit", () => {
    expect(resolveSectionsTarget({ id: "p1", status: "published" }, false)).toEqual({
      mode: "live",
      autoInit: true,
    });
  });

  it("published con borrador → draft", () => {
    expect(resolveSectionsTarget({ id: "p1", status: "published" }, true)).toEqual({ mode: "draft" });
  });
});

describe("runDraftMutation", () => {
  it("live puro: ejecuta ops.live fuera de tx, draft=false y autoInitSections=0 (byte-igual)", async () => {
    const o = ops();
    const result = await runDraftMutation({ id: "p1", status: "draft" }, { mode: "live" }, o);

    expect(result).toEqual({ result: "LIVE", draft: false, autoInitSections: 0 });
    expect(o.live).toHaveBeenCalledTimes(1);
    expect(o.draft).not.toHaveBeenCalled();
    expect(db.transaction).not.toHaveBeenCalled(); // sin tx en el camino live
    expect(initDraftFromLive).not.toHaveBeenCalled();
  });

  it("draft activo: corre ops.draft en tx, draft=true, sin auto-init", async () => {
    const o = ops();
    const result = await runDraftMutation(
      { id: "p1", status: "published" },
      { mode: "draft" },
      o
    );

    expect(result).toEqual({ result: "DRAFT", draft: true, autoInitSections: 0 });
    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(o.draft).toHaveBeenCalledWith(tx); // recibe el tx de la transacción
    expect(o.live).not.toHaveBeenCalled();
    expect(initDraftFromLive).not.toHaveBeenCalled();
  });

  it("published sin borrador: auto-init clona en la MISMA tx y la mutación corre sobre el draft", async () => {
    const o = ops();
    const result = await runDraftMutation(
      { id: "p1", status: "published" },
      { mode: "live", autoInit: true },
      o
    );

    expect(result.draft).toBe(true);
    expect(result.autoInitSections).toBe(2);
    expect(initDraftFromLive).toHaveBeenCalledWith("p1", tx); // clone dentro de la tx
    expect(o.draft).toHaveBeenCalledWith(tx);
    expect(o.live).not.toHaveBeenCalled();
  });

  it("O1 anti-deadlock: el auto-init lockea la página FOR UPDATE como PRIMERA statement de la tx, antes de tocar drafts", async () => {
    const o = ops();
    const callOrder: string[] = [];
    chain.for.mockImplementation(() => {
      callOrder.push("lock");
      return chain;
    });
    (initDraftFromLive as jest.Mock).mockImplementation(async () => {
      callOrder.push("init");
      return 1;
    });

    await runDraftMutation({ id: "p1", status: "published" }, { mode: "live", autoInit: true }, o);

    expect(callOrder).toEqual(["lock", "init"]); // lock de página ANTES del clone (§1.7)
    expect(chain.for).toHaveBeenCalledWith("update"); // SELECT ... FOR UPDATE
  });

  it("O1: si la página no existe en el lock (borrada concurrentemente) lanza y la tx no muta nada", async () => {
    chain.then = (res: any, rej: any) => Promise.resolve([]).then(res, rej); // lock sin fila
    const o = ops();

    await expect(
      runDraftMutation({ id: "p1", status: "published" }, { mode: "live", autoInit: true }, o)
    ).rejects.toThrow(/inexistente durante auto-init/);
    expect(initDraftFromLive).not.toHaveBeenCalled();
    expect(o.draft).not.toHaveBeenCalled();
    chain.then = (res: any, rej: any) => Promise.resolve([{ id: "p1" }]).then(res, rej);
  });

  it("propaga errores de ops.draft (rollback total de la tx)", async () => {
    const o = ops();
    o.draft.mockRejectedValue(new Error("boom"));

    await expect(
      runDraftMutation({ id: "p1", status: "published" }, { mode: "draft" }, o)
    ).rejects.toThrow("boom");
  });
});

describe("auditDraftAutoCreate", () => {
  it("emite marketing_page_draft CREATE con newValues {sectionCount} y metadata action draft_auto_created (post-commit, fuera de tx)", async () => {
    await auditDraftAutoCreate("p1", 3, { userId: "u1", ipAddress: "1.2.3.4" });

    expect(auditCreate).toHaveBeenCalledWith(
      "marketing_page_draft",
      "p1",
      { sectionCount: 3 },
      expect.objectContaining({
        userId: "u1",
        ipAddress: "1.2.3.4",
        metadata: { action: "draft_auto_created", draft: true },
      })
    );
  });

  it("nunca lanza: el audit fallido post-commit no rompe la request", async () => {
    (auditCreate as jest.Mock).mockRejectedValueOnce(new Error("audit down"));
    await expect(auditDraftAutoCreate("p1", 1, { userId: "u1" })).resolves.toBeUndefined();
  });
});
