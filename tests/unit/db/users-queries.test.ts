/**
 * Unit tests de queries de usuarios (users) con db mockeado — Fase M.
 * Cubre: listUsers (clamps + select seguro sin passwordHash + filtros +
 * escape ILIKE), countUsers (where compartido), getUserByIdSafe,
 * createUserByAdmin (TEMPORARY + emailVerifiedAt + email normalizado),
 * updateUserRole/updateUserStatus (set + returning seguro).
 * @jest-environment node
 */
jest.mock("@/lib/db", () => {
  const makeChain = () => {
    const c: Record<string, jest.Mock> = {} as any;
    for (const m of ["from", "where", "set", "values", "orderBy", "limit", "offset", "groupBy"]) {
      c[m] = jest.fn(() => c);
    }
    c.returning = jest.fn(async () => []);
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
import {
  listUsers,
  countUsers,
  getUserByIdSafe,
  createUserByAdmin,
  updateUserRole,
  updateUserStatus,
  countUsersByRole,
} from "@/lib/db/queries/users";

type Chain = Record<string, jest.Mock>;

/** Select-chain con un único método terminal que resuelve a `rows`. */
function selectChain(terminal: "where" | "limit" | "offset", rows: unknown[]): Chain {
  const chain: any = {};
  for (const m of ["from", "where", "orderBy", "limit", "offset"]) {
    chain[m] = jest.fn(() => chain);
  }
  chain[terminal] = jest.fn(async () => rows);
  return chain;
}

/** Mutation-chain (insert/update) terminal en `.returning()`. */
function mutationChain(rows: unknown[]): Chain {
  const c: any = {};
  for (const m of ["values", "set", "where"]) {
    c[m] = jest.fn(() => c);
  }
  c.returning = jest.fn(async () => rows);
  return c;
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

const safeUser = {
  id: "u1",
  email: "ana@example.com",
  firstName: "Ana",
  lastName: "Pérez",
  role: "USER" as const,
  status: "ACTIVE" as const,
  createdAt: new Date("2026-11-01T10:00:00Z"),
  updatedAt: new Date("2026-11-01T10:00:00Z"),
};

describe("listUsers", () => {
  it("pagina con limit/offset y retorna users + total", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(selectChain("offset", [safeUser]))
      .mockReturnValueOnce(selectChain("where", [{ count: 1 }]));

    const result = await listUsers({ limit: 50, offset: 0 });

    expect(result.total).toBe(1);
    expect(result.users).toHaveLength(1);
    expect(result.users[0]).toEqual(safeUser);
    const listChain = (db.select as jest.Mock).mock.results[0].value as Chain;
    expect(listChain.limit).toHaveBeenCalledWith(50);
    expect(listChain.offset).toHaveBeenCalledWith(0);
    expect(listChain.orderBy).toHaveBeenCalled(); // createdAt desc
  });

  it("recorta limit a [1..100] y offset a >=0", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(selectChain("offset", []))
      .mockReturnValueOnce(selectChain("where", [{ count: 0 }]));

    await listUsers({ limit: 999, offset: -5 });

    const listChain = (db.select as jest.Mock).mock.results[0].value as Chain;
    expect(listChain.limit).toHaveBeenCalledWith(100);
    expect(listChain.offset).toHaveBeenCalledWith(0);
  });

  it("selecciona solo columnas seguras — jamás passwordHash", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(selectChain("offset", []))
      .mockReturnValueOnce(selectChain("where", [{ count: 0 }]));

    await listUsers();

    const cols = (db.select as jest.Mock).mock.calls[0][0];
    expect(cols).not.toHaveProperty("passwordHash");
    expect(Object.keys(cols)).toEqual([
      "id",
      "email",
      "firstName",
      "lastName",
      "role",
      "status",
      "createdAt",
      "updatedAt",
    ]);
  });

  it("sin filtros no filtra (where undefined)", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(selectChain("offset", []))
      .mockReturnValueOnce(selectChain("where", [{ count: 0 }]));

    await listUsers();

    const listChain = (db.select as jest.Mock).mock.results[0].value as Chain;
    expect(listChain.where).toHaveBeenCalledWith(undefined);
  });

  it("aplica eq(role) y eq(status) cuando se pasan", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(selectChain("offset", []))
      .mockReturnValueOnce(selectChain("where", [{ count: 0 }]));

    await listUsers({ role: "EDITOR", status: "LOCKED" });

    const listChain = (db.select as jest.Mock).mock.results[0].value as Chain;
    const params = paramValues(listChain.where.mock.calls[0][0]);
    expect(params).toContain("EDITOR");
    expect(params).toContain("LOCKED");
  });

  it("escapa %, _ y \\ del search en el patrón ILIKE (risk §9)", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(selectChain("offset", []))
      .mockReturnValueOnce(selectChain("where", [{ count: 0 }]));

    await listUsers({ search: "a%b_c\\d" });

    const listChain = (db.select as jest.Mock).mock.results[0].value as Chain;
    const listParams = paramValues(listChain.where.mock.calls[0][0]);
    expect(listParams).toContain("%a\\%b\\_c\\\\d%");
    // count usa el MISMO builder de where (mismo patrón escapado)
    const countChain = (db.select as jest.Mock).mock.results[1].value as Chain;
    const countParams = paramValues(countChain.where.mock.calls[0][0]);
    expect(countParams).toContain("%a\\%b\\_c\\\\d%");
  });

  it("trimmea el search vacío a sin filtro", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(selectChain("offset", []))
      .mockReturnValueOnce(selectChain("where", [{ count: 0 }]));

    await listUsers({ search: "   " });

    const listChain = (db.select as jest.Mock).mock.results[0].value as Chain;
    expect(listChain.where).toHaveBeenCalledWith(undefined);
  });
});

describe("countUsers", () => {
  it("retorna el conteo con where undefined sin filtros", async () => {
    (db.select as jest.Mock).mockReturnValueOnce(selectChain("where", [{ count: 7 }]));
    expect(await countUsers()).toBe(7);
    const chain = (db.select as jest.Mock).mock.results[0].value as Chain;
    expect(chain.where).toHaveBeenCalledWith(undefined);
  });

  it("retorna 0 si la query no devuelve filas", async () => {
    (db.select as jest.Mock).mockReturnValueOnce(selectChain("where", []));
    expect(await countUsers({ role: "ADMIN" })).toBe(0);
  });
});

describe("getUserByIdSafe", () => {
  it("retorna el usuario por id sin passwordHash", async () => {
    (db.select as jest.Mock).mockReturnValueOnce(selectChain("limit", [safeUser]));
    expect(await getUserByIdSafe("u1")).toEqual(safeUser);
    const cols = (db.select as jest.Mock).mock.calls[0][0];
    expect(cols).not.toHaveProperty("passwordHash");
  });

  it("retorna null si no existe", async () => {
    (db.select as jest.Mock).mockReturnValueOnce(selectChain("limit", []));
    expect(await getUserByIdSafe("nope")).toBeNull();
  });
});

describe("createUserByAdmin", () => {
  it("nace TEMPORARY + emailVerifiedAt con email normalizado", async () => {
    const chain = mutationChain([safeUser]);
    (db.insert as jest.Mock).mockReturnValue(chain);

    const result = await createUserByAdmin({
      email: "ANA@Example.COM",
      firstName: "Ana",
      lastName: "Pérez",
      role: "USER",
      passwordHash: "$2b$10$hash",
    });

    expect(result).toEqual(safeUser);
    const values = chain.values.mock.calls[0][0];
    expect(values).toMatchObject({
      email: "ana@example.com", // normalizado a minúsculas
      firstName: "Ana",
      lastName: "Pérez",
      role: "USER",
      passwordHash: "$2b$10$hash", // el route calcula el hash; aquí solo se persiste
      status: "TEMPORARY",
    });
    expect(values.emailVerifiedAt).toBeInstanceOf(Date); // D3: nace verificado
  });

  it("el returning nunca incluye passwordHash", async () => {
    const chain = mutationChain([safeUser]);
    (db.insert as jest.Mock).mockReturnValue(chain);

    await createUserByAdmin({
      email: "a@b.co",
      firstName: "A",
      lastName: "B",
      role: "USER",
      passwordHash: "x",
    });

    const returningCols = chain.returning.mock.calls[0][0];
    expect(returningCols).not.toHaveProperty("passwordHash");
  });
});

describe("updateUserRole", () => {
  it("setea role + updatedAt y retorna la fila", async () => {
    const updated = { ...safeUser, role: "EDITOR" as const };
    const chain = mutationChain([updated]);
    (db.update as jest.Mock).mockReturnValue(chain);

    const result = await updateUserRole("u1", "EDITOR");

    expect(result).toEqual(updated);
    const setArg = chain.set.mock.calls[0][0];
    expect(setArg.role).toBe("EDITOR");
    expect(setArg.updatedAt).toBeInstanceOf(Date);
    expect(chain.where).toHaveBeenCalled();
    expect(chain.returning.mock.calls[0][0]).not.toHaveProperty("passwordHash");
  });

  it("retorna null si la fila ya no existe", async () => {
    (db.update as jest.Mock).mockReturnValue(mutationChain([]));
    expect(await updateUserRole("nope", "USER")).toBeNull();
  });
});

describe("countUsersByRole", () => {
  it("agrupa por rol con defaults 0 para los roles sin filas", async () => {
    const chain: any = {};
    for (const m of ["from", "where"]) {
      chain[m] = jest.fn(() => chain);
    }
    chain.groupBy = jest.fn(async () => [
      { role: "USER", count: 5 },
      { role: "SUPER_ADMIN", count: 2 },
    ]);
    (db.select as jest.Mock).mockReturnValue(chain);

    const result = await countUsersByRole();

    expect(result).toEqual({ USER: 5, EDITOR: 0, ADMIN: 0, SUPER_ADMIN: 2 });
    expect(chain.groupBy).toHaveBeenCalled();
  });

  it("retorna los 4 roles en 0 si no hay filas", async () => {
    const chain: any = {};
    for (const m of ["from", "where"]) {
      chain[m] = jest.fn(() => chain);
    }
    chain.groupBy = jest.fn(async () => []);
    (db.select as jest.Mock).mockReturnValue(chain);

    expect(await countUsersByRole()).toEqual({ USER: 0, EDITOR: 0, ADMIN: 0, SUPER_ADMIN: 0 });
  });
});

describe("updateUserStatus", () => {
  it("setea status + updatedAt por id y retorna la fila", async () => {
    const updated = { ...safeUser, status: "LOCKED" as const };
    const chain = mutationChain([updated]);
    (db.update as jest.Mock).mockReturnValue(chain);

    const result = await updateUserStatus("u1", "LOCKED");

    expect(result).toEqual(updated);
    const setArg = chain.set.mock.calls[0][0];
    expect(setArg.status).toBe("LOCKED");
    expect(setArg.updatedAt).toBeInstanceOf(Date);
    expect(chain.where).toHaveBeenCalled(); // por id, no por email
  });

  it("activa (ACTIVE) sin restricciones adicionales", async () => {
    const chain = mutationChain([{ ...safeUser, status: "ACTIVE" as const }]);
    (db.update as jest.Mock).mockReturnValue(chain);

    const result = await updateUserStatus("u1", "ACTIVE");
    expect(result?.status).toBe("ACTIVE");
  });

  it("retorna null si la fila ya no existe", async () => {
    (db.update as jest.Mock).mockReturnValue(mutationChain([]));
    expect(await updateUserStatus("nope", "ACTIVE")).toBeNull();
  });
});
