/**
 * Unit tests de queries de contactos (contact_messages) con db mockeado.
 * Cubre: createContactMessage (values + returning), listContactMessages
 * (clamp limit/offset + filtro status + total), getContactMessageById
 * (findFirst), updateContactTriage (patch + updatedAt + returning).
 * @jest-environment node
 */
jest.mock("@/lib/db", () => {
  const makeChain = () => {
    const c: Record<string, jest.Mock> = {} as any;
    c.from = jest.fn(() => c);
    c.where = jest.fn(() => c);
    c.values = jest.fn(() => c);
    c.set = jest.fn(() => c);
    c.returning = jest.fn(async () => []);
    return c;
  };

  const insertChain = makeChain();
  const updateChain = makeChain();

  return {
    db: {
      query: {
        contactMessages: { findMany: jest.fn(), findFirst: jest.fn() },
      },
      insert: jest.fn(() => insertChain),
      select: jest.fn(() => {
        const c: Record<string, jest.Mock> = {} as any;
        c.from = jest.fn(() => c);
        c.where = jest.fn(async () => [{ count: 0 }]);
        return c;
      }),
      update: jest.fn(() => updateChain),
    },
  };
});

import { db } from "@/lib/db";
import {
  createContactMessage,
  listContactMessages,
  getContactMessageById,
  updateContactTriage,
} from "@/lib/db/queries/contacts";

type Chain = Record<string, jest.Mock>;

const insertChain = (db.insert as jest.Mock)() as Chain;
const updateChain = (db.update as jest.Mock)() as Chain;

function resetChain(c: Chain) {
  for (const m of ["from", "where", "values", "set"]) {
    (c[m] as jest.Mock).mockImplementation(() => c);
  }
  c.returning.mockImplementation(async () => []);
}

beforeEach(() => {
  jest.clearAllMocks();
  resetChain(insertChain);
  resetChain(updateChain);
  (db.insert as jest.Mock).mockImplementation(() => insertChain);
  (db.update as jest.Mock).mockImplementation(() => updateChain);
});

const baseContact = {
  id: "c1",
  name: "Ana Pérez",
  email: "ana@example.com",
  message: "Hola, quiero información.",
  status: "new" as const,
  notes: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("createContactMessage", () => {
  it("inserta name/email/message y retorna la fila", async () => {
    insertChain.returning.mockResolvedValue([baseContact]);
    const values: any[] = [];
    (insertChain.values as jest.Mock).mockImplementation((v: any) => {
      values.push(v);
      return insertChain;
    });

    const result = await createContactMessage({
      name: "Ana Pérez",
      email: "ana@example.com",
      message: "Hola, quiero información.",
    });

    expect(result).toEqual(baseContact);
    expect(values[0]).toEqual({
      name: "Ana Pérez",
      email: "ana@example.com",
      message: "Hola, quiero información.",
    });
    // status queda en default 'new' (defaultNow del DEFAULT de columna)
    expect(values[0].status).toBeUndefined();
  });
});

describe("listContactMessages", () => {
  it("pagina con limit/offset y retorna contacts + total", async () => {
    (db.query.contactMessages.findMany as jest.Mock).mockResolvedValue([
      baseContact,
    ]);
    (db.select as jest.Mock).mockImplementation(() => {
      const c: any = {};
      c.from = jest.fn(() => c);
      c.where = jest.fn(async () => [{ count: 1 }]);
      return c;
    });

    const result = await listContactMessages({ limit: 50, offset: 0 });

    expect(result.total).toBe(1);
    expect(result.contacts).toHaveLength(1);
    const args = (db.query.contactMessages.findMany as jest.Mock).mock.calls[0][0];
    expect(args.limit).toBe(50);
    expect(args.offset).toBe(0);
  });

  it("recorta limit a [1..100] y offset a >=0", async () => {
    (db.query.contactMessages.findMany as jest.Mock).mockResolvedValue([]);
    (db.select as jest.Mock).mockImplementation(() => {
      const c: any = {};
      c.from = jest.fn(() => c);
      c.where = jest.fn(async () => [{ count: 0 }]);
      return c;
    });

    await listContactMessages({ limit: 999, offset: -5 });
    const args = (db.query.contactMessages.findMany as jest.Mock).mock.calls[0][0];
    expect(args.limit).toBe(100);
    expect(args.offset).toBe(0);
  });

  it("aplica filtro eq(status) cuando se pasa status", async () => {
    (db.query.contactMessages.findMany as jest.Mock).mockResolvedValue([]);
    (db.select as jest.Mock).mockImplementation(() => {
      const c: any = {};
      c.from = jest.fn(() => c);
      c.where = jest.fn(async () => [{ count: 0 }]);
      return c;
    });

    await listContactMessages({ status: "new" });
    const args = (db.query.contactMessages.findMany as jest.Mock).mock.calls[0][0];
    expect(args.where).toBeDefined();
    // count respeta el mismo filtro
    const countWhere = (db.select as jest.Mock).mock.results[0].value.where;
    expect(countWhere).toHaveBeenCalled();
    expect(countWhere.mock.calls.length).toBeGreaterThan(0);
  });

  it("sin status no filtra (where undefined)", async () => {
    (db.query.contactMessages.findMany as jest.Mock).mockResolvedValue([]);
    (db.select as jest.Mock).mockImplementation(() => {
      const c: any = {};
      c.from = jest.fn(() => c);
      c.where = jest.fn(async () => [{ count: 0 }]);
      return c;
    });

    await listContactMessages();
    const args = (db.query.contactMessages.findMany as jest.Mock).mock.calls[0][0];
    expect(args.where).toBeUndefined();
  });
});

describe("getContactMessageById", () => {
  it("retorna el contacto por id", async () => {
    (db.query.contactMessages.findFirst as jest.Mock).mockResolvedValue(
      baseContact
    );
    expect(await getContactMessageById("c1")).toEqual(baseContact);
  });

  it("retorna undefined si no existe", async () => {
    (db.query.contactMessages.findFirst as jest.Mock).mockResolvedValue(
      undefined
    );
    expect(await getContactMessageById("nope")).toBeUndefined();
  });
});

describe("updateContactTriage", () => {
  it("aplica el patch con updatedAt y retorna la fila", async () => {
    const updated = {
      ...baseContact,
      status: "contacted" as const,
      notes: "Llamada hecha",
    };
    updateChain.returning.mockResolvedValue([updated]);
    const sets: any[] = [];
    (updateChain.set as jest.Mock).mockImplementation((v: any) => {
      sets.push(v);
      return updateChain;
    });

    const result = await updateContactTriage("c1", {
      status: "contacted",
      notes: "Llamada hecha",
    });

    expect(result).toEqual(updated);
    expect(sets[0]).toMatchObject({
      status: "contacted",
      notes: "Llamada hecha",
    });
    expect(sets[0].updatedAt).toBeInstanceOf(Date);
    expect(db.update).toHaveBeenCalled();
  });

  it("permite notes null para limpiar", async () => {
    updateChain.returning.mockResolvedValue([
      { ...baseContact, notes: null },
    ]);
    const sets: any[] = [];
    (updateChain.set as jest.Mock).mockImplementation((v: any) => {
      sets.push(v);
      return updateChain;
    });

    await updateContactTriage("c1", { notes: null });
    expect(sets[0]).toMatchObject({ notes: null });
  });

  it("retorna undefined si el id no existe", async () => {
    updateChain.returning.mockResolvedValue([]);
    expect(await updateContactTriage("nope", { status: "closed" })).toBeUndefined();
  });
});
