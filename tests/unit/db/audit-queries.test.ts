/**
 * Unit tests de queries de auditoría (audit_logs) con db mockeado — Fase M.
 * Cubre: listAuditLogs (clamps + alias del contrato + filtros actor/action/
 * from/to + where compartido con countAuditLogs) y el carácter SOLO-LECTURA
 * del módulo (cero insert/update).
 * @jest-environment node
 */
jest.mock("@/lib/db", () => {
  const makeChain = () => {
    const c: Record<string, jest.Mock> = {} as any;
    for (const m of ["from", "leftJoin", "where", "orderBy", "limit", "offset"]) {
      c[m] = jest.fn(() => c);
    }
    return c;
  };

  return {
    db: {
      insert: jest.fn(() => makeChain()),
      update: jest.fn(() => makeChain()),
      select: jest.fn(() => makeChain()),
    },
  };
});

import { db } from "@/lib/db";
import { listAuditLogs, countAuditLogs } from "@/lib/db/queries/audit";

type Chain = Record<string, jest.Mock>;

/** Select-chain con un único método terminal que resuelve a `rows`. */
function selectChain(terminal: "where" | "offset", rows: unknown[]): Chain {
  const chain: any = {};
  for (const m of ["from", "leftJoin", "where", "orderBy", "limit", "offset"]) {
    chain[m] = jest.fn(() => chain);
  }
  chain[terminal] = jest.fn(async () => rows);
  return chain;
}

/**
 * Recolecta los valores bound de una expresión SQL de drizzle recorriendo
 * queryChunks: strings crudos y `Param.value` son params; `StringChunk`
 * (texto literal SQL) y columnas se omiten.
 */
function paramValues(node: unknown, out: string[] = []): string[] {
  if (node == null) return out;
  if (typeof node === "string") {
    out.push(node);
    return out;
  }
  if (Array.isArray(node)) {
    node.forEach((n) => paramValues(n, out));
    return out;
  }
  if (typeof node === "object") {
    const n = node as any;
    const cn = n.constructor?.name;
    if (cn === "StringChunk") return out;
    if (cn === "Date") {
      out.push(n.toISOString());
      return out;
    }
    if (cn === "Param") {
      out.push(n.value instanceof Date ? n.value.toISOString() : String(n.value));
      return out;
    }
    if (n.queryChunks) paramValues(n.queryChunks, out);
  }
  return out;
}

beforeEach(() => {
  jest.clearAllMocks();
});

const baseLog = {
  id: "a1",
  actorId: "u1",
  action: "user_created",
  entityName: "user",
  entityId: "u2",
  oldValues: null,
  newValues: { email: "x@y.co" },
  metadata: { field: "role" },
  ipAddress: "127.0.0.1",
  createdAt: new Date("2026-11-01T12:00:00Z"),
};

describe("listAuditLogs", () => {
  it("pagina con limit/offset y retorna logs + total (createdAt desc)", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(selectChain("offset", [baseLog]))
      .mockReturnValueOnce(selectChain("where", [{ count: 1 }]));

    const result = await listAuditLogs({ limit: 50, offset: 0 });

    expect(result.total).toBe(1);
    expect(result.logs).toHaveLength(1);
    expect(result.logs[0]).toEqual(baseLog);
    const listChain = (db.select as jest.Mock).mock.results[0].value as Chain;
    expect(listChain.limit).toHaveBeenCalledWith(50);
    expect(listChain.offset).toHaveBeenCalledWith(0);
    expect(listChain.orderBy).toHaveBeenCalled(); // createdAt desc
  });

  it("recorta limit a [1..100] y offset a >=0", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(selectChain("offset", []))
      .mockReturnValueOnce(selectChain("where", [{ count: 0 }]));

    await listAuditLogs({ limit: 999, offset: -5 });

    const listChain = (db.select as jest.Mock).mock.results[0].value as Chain;
    expect(listChain.limit).toHaveBeenCalledWith(100);
    expect(listChain.offset).toHaveBeenCalledWith(0);
  });

  it("usa los alias del contrato: actorId→user_id, action→action_type, +actorEmail (O4)", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(selectChain("offset", []))
      .mockReturnValueOnce(selectChain("where", [{ count: 0 }]));

    await listAuditLogs();

    const cols = (db.select as jest.Mock).mock.calls[0][0];
    expect(Object.keys(cols)).toEqual([
      "id",
      "actorId",
      "actorEmail",
      "action",
      "entityName",
      "entityId",
      "oldValues",
      "newValues",
      "metadata",
      "ipAddress",
      "createdAt",
    ]);
    expect((cols.actorId as any).name).toBe("user_id");
    expect((cols.action as any).name).toBe("action_type");
    expect(cols).not.toHaveProperty("passwordHash");

    // Join aditivo O4: leftJoin a users para traer el email del actor.
    const listChain = (db.select as jest.Mock).mock.results[0].value as Chain;
    expect(listChain.leftJoin).toHaveBeenCalled();
  });

  it("sin filtros no filtra (where undefined)", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(selectChain("offset", []))
      .mockReturnValueOnce(selectChain("where", [{ count: 0 }]));

    await listAuditLogs();

    const listChain = (db.select as jest.Mock).mock.results[0].value as Chain;
    expect(listChain.where).toHaveBeenCalledWith(undefined);
  });

  it("mapea actorId→userId y action→actionType como eq", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(selectChain("offset", []))
      .mockReturnValueOnce(selectChain("where", [{ count: 0 }]));

    await listAuditLogs({ actorId: "u1", action: "user_created" });

    const listChain = (db.select as jest.Mock).mock.results[0].value as Chain;
    const params = paramValues(listChain.where.mock.calls[0][0]);
    expect(params).toContain("u1");
    expect(params).toContain("user_created");
  });

  it("from/to agregan rangos sobre createdAt", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(selectChain("offset", []))
      .mockReturnValueOnce(selectChain("where", [{ count: 0 }]));

    const from = new Date("2026-11-01T00:00:00Z");
    const to = new Date("2026-11-02T00:00:00Z");
    await listAuditLogs({ from, to });

    const listChain = (db.select as jest.Mock).mock.results[0].value as Chain;
    // gte/lte empaquetan el Date como Param → lo vemos en los chunks
    const params = paramValues(listChain.where.mock.calls[0][0]);
    expect(params).toContain(from.toISOString());
    expect(params).toContain(to.toISOString());
  });
});

describe("countAuditLogs", () => {
  it("retorna el conteo con where undefined sin filtros", async () => {
    (db.select as jest.Mock).mockReturnValueOnce(selectChain("where", [{ count: 4 }]));
    expect(await countAuditLogs()).toBe(4);
    const chain = (db.select as jest.Mock).mock.results[0].value as Chain;
    expect(chain.where).toHaveBeenCalledWith(undefined);
  });

  it("comparte el mismo builder de where con filtros", async () => {
    (db.select as jest.Mock).mockReturnValueOnce(selectChain("where", [{ count: 2 }]));

    expect(await countAuditLogs({ actorId: "u1", action: "login" })).toBe(2);
    const chain = (db.select as jest.Mock).mock.results[0].value as Chain;
    const params = paramValues(chain.where.mock.calls[0][0]);
    expect(params).toContain("u1");
    expect(params).toContain("login");
  });

  it("retorna 0 si la query no devuelve filas", async () => {
    (db.select as jest.Mock).mockReturnValueOnce(selectChain("where", []));
    expect(await countAuditLogs({ action: "nada" })).toBe(0);
  });
});

describe("solo lectura", () => {
  it("el módulo jamás llama insert ni update", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(selectChain("offset", [baseLog]))
      .mockReturnValueOnce(selectChain("where", [{ count: 1 }]));

    await listAuditLogs();

    expect(db.insert).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
  });
});
