/**
 * Unit tests de queries de sesiones admin (admin-sessions) con db mockeado —
 * Fase O E4. Cubre: listSessions (clamps + select seguro SIN token + filtros
 * userId/status + where compartido con countSessions + status derivado),
 * countSessions, revokeSessionById/ByUserId (.returning), countActiveSessions.
 * @jest-environment node
 */
jest.mock("@/lib/db", () => {
  const makeChain = () => {
    const c: Record<string, jest.Mock> = {} as any;
    for (const m of ["from", "leftJoin", "where", "orderBy", "limit", "offset", "delete"]) {
      c[m] = jest.fn(() => c);
    }
    c.returning = jest.fn(async () => []);
    return c;
  };

  return {
    db: {
      insert: jest.fn(() => makeChain()),
      update: jest.fn(() => makeChain()),
      delete: jest.fn(() => makeChain()),
      select: jest.fn(() => makeChain()),
    },
  };
});

import { db } from "@/lib/db";
import {
  listSessions,
  countSessions,
  revokeSessionById,
  revokeSessionsByUserId,
  countActiveSessions,
} from "@/lib/db/queries/admin-sessions";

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

/** Delete-chain terminal en `.returning()`. */
function deleteChain(rows: unknown[]): Chain {
  const c: any = {};
  c.where = jest.fn(() => c);
  c.returning = jest.fn(async () => rows);
  return c;
}

/**
 * Recolecta los valores bound de una expresión SQL de drizzle recorriendo
 * queryChunks: strings crudos y `Param.value` son params.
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
    if (cn === "Param") {
      out.push(String(n.value));
      return out;
    }
    if (n.queryChunks) paramValues(n.queryChunks, out);
  }
  return out;
}

beforeEach(() => {
  jest.clearAllMocks();
});

const baseSession = {
  id: "s1",
  userId: "u1",
  userEmail: "ana@example.com",
  deviceInfo: "Chrome",
  ipAddress: "1.2.3.4",
  createdAt: new Date("2026-11-01T10:00:00Z"),
  lastActivityAt: new Date("2026-11-01T11:00:00Z"),
  expiresAt: new Date("2099-01-01T00:00:00Z"),
};

describe("listSessions", () => {
  it("pagina con limit/offset y retorna sessions + total", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(selectChain("offset", [{ ...baseSession }]))
      .mockReturnValueOnce(selectChain("where", [{ count: 1 }]));

    const result = await listSessions({ limit: 50, offset: 0 });

    expect(result.total).toBe(1);
    expect(result.sessions).toHaveLength(1);
    expect(result.sessions[0].status).toBe("active"); // expiresAt futuro
    const listChain = (db.select as jest.Mock).mock.results[0].value as Chain;
    expect(listChain.limit).toHaveBeenCalledWith(50);
    expect(listChain.offset).toHaveBeenCalledWith(0);
    expect(listChain.orderBy).toHaveBeenCalled(); // lastActivityAt desc
    expect(listChain.leftJoin).toHaveBeenCalled(); // join O4 a users
  });

  it("recorta limit a [1..100] y offset a >=0", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(selectChain("offset", []))
      .mockReturnValueOnce(selectChain("where", [{ count: 0 }]));

    await listSessions({ limit: 999, offset: -5 });

    const listChain = (db.select as jest.Mock).mock.results[0].value as Chain;
    expect(listChain.limit).toHaveBeenCalledWith(100);
    expect(listChain.offset).toHaveBeenCalledWith(0);
  });

  it("selecciona solo columnas seguras — jamás token", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(selectChain("offset", []))
      .mockReturnValueOnce(selectChain("where", [{ count: 0 }]));

    await listSessions();

    const cols = (db.select as jest.Mock).mock.calls[0][0];
    expect(cols).not.toHaveProperty("token");
    expect(Object.keys(cols)).toEqual([
      "id",
      "userId",
      "userEmail",
      "deviceInfo",
      "ipAddress",
      "createdAt",
      "lastActivityAt",
      "expiresAt",
    ]);
  });

  it("status=active (default) agrega gt(expiresAt); all no filtra por expiración", async () => {
    // Bloque 1: listSessions() default ⇒ where con gt(expiresAt) en list y count.
    (db.select as jest.Mock)
      .mockReturnValueOnce(selectChain("offset", []))
      .mockReturnValueOnce(selectChain("where", [{ count: 0 }]));
    await listSessions();
    const activeParams = paramValues(
      ((db.select as jest.Mock).mock.results[0].value as Chain).where.mock.calls[0][0]
    );
    // El where compartido compara expiresAt (gt) con la columna y un Date.
    expect(activeParams.length).toBeGreaterThan(0);

    // Bloque 2: status=all ⇒ where undefined (sin userId y sin filtro expiración).
    (db.select as jest.Mock)
      .mockReturnValueOnce(selectChain("offset", []))
      .mockReturnValueOnce(selectChain("where", [{ count: 0 }]));
    await listSessions({ status: "all" });
    const allChain = (db.select as jest.Mock).mock.results[2].value as Chain;
    expect(allChain.where).toHaveBeenCalledWith(undefined);
  });

  it("filtra por userId con eq compartido entre list y count", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(selectChain("offset", []))
      .mockReturnValueOnce(selectChain("where", [{ count: 0 }]));

    await listSessions({ userId: "u1", status: "all" });

    const listChain = (db.select as jest.Mock).mock.results[0].value as Chain;
    const listParams = paramValues(listChain.where.mock.calls[0][0]);
    expect(listParams).toContain("u1");
    const countChain = (db.select as jest.Mock).mock.results[1].value as Chain;
    const countParams = paramValues(countChain.where.mock.calls[0][0]);
    expect(countParams).toContain("u1");
  });

  it("deriva status expired cuando expiresAt está en el pasado", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(
        selectChain("offset", [{ ...baseSession, expiresAt: new Date("2020-01-01T00:00:00Z") }])
      )
      .mockReturnValueOnce(selectChain("where", [{ count: 1 }]));

    const result = await listSessions();
    expect(result.sessions[0].status).toBe("expired");
  });
});

describe("countSessions", () => {
  it("default status=active ⇒ where con gt(expiresAt); status=all ⇒ where undefined", async () => {
    (db.select as jest.Mock).mockReturnValueOnce(selectChain("where", [{ count: 7 }]));
    expect(await countSessions()).toBe(7);
    const activeChain = (db.select as jest.Mock).mock.results[0].value as Chain;
    expect(activeChain.where.mock.calls[0][0]).toBeDefined(); // gt(expiresAt)

    (db.select as jest.Mock).mockReturnValueOnce(selectChain("where", [{ count: 3 }]));
    expect(await countSessions({ status: "all" })).toBe(3);
    const allChain = (db.select as jest.Mock).mock.results[1].value as Chain;
    expect(allChain.where).toHaveBeenCalledWith(undefined);
  });

  it("retorna 0 si la query no devuelve filas", async () => {
    (db.select as jest.Mock).mockReturnValueOnce(selectChain("where", []));
    expect(await countSessions({ status: "all" })).toBe(0);
  });
});

describe("revokeSessionById", () => {
  it("borra por id y retorna {id, userId} via .returning()", async () => {
    const chain = deleteChain([{ id: "s1", userId: "u1" }]);
    (db.delete as jest.Mock).mockReturnValue(chain);

    const revoked = await revokeSessionById("s1");

    expect(revoked).toEqual([{ id: "s1", userId: "u1" }]);
    expect(chain.where).toHaveBeenCalled();
    expect(chain.returning).toHaveBeenCalledWith({ id: expect.anything(), userId: expect.anything() });
  });

  it("retorna [] si el id no existe (404 del route)", async () => {
    (db.delete as jest.Mock).mockReturnValue(deleteChain([]));
    expect(await revokeSessionById("nope")).toEqual([]);
  });
});

describe("revokeSessionsByUserId", () => {
  it("borra por userId y retorna las filas borradas", async () => {
    const chain = deleteChain([{ id: "s1" }, { id: "s2" }]);
    (db.delete as jest.Mock).mockReturnValue(chain);

    const revoked = await revokeSessionsByUserId("u1");

    expect(revoked).toHaveLength(2);
    expect(chain.where).toHaveBeenCalled();
  });

  it("retorna [] si el usuario no tiene sesiones", async () => {
    (db.delete as jest.Mock).mockReturnValue(deleteChain([]));
    expect(await revokeSessionsByUserId("nobody")).toEqual([]);
  });
});

describe("countActiveSessions", () => {
  it("cuenta las no expiradas (expiresAt > now)", async () => {
    (db.select as jest.Mock).mockReturnValueOnce(selectChain("where", [{ count: 3 }]));
    expect(await countActiveSessions()).toBe(3);
  });

  it("retorna 0 si no hay filas", async () => {
    (db.select as jest.Mock).mockReturnValueOnce(selectChain("where", []));
    expect(await countActiveSessions()).toBe(0);
  });
});
