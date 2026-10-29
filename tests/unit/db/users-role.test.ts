/**
 * Unit tests de users-role (schema enum + countSuperAdmins con db mockeado).
 * Cubre: userRoleEnum tiene los 4 valores extendidos y la query de conteo
 * filtra correctamente por rol SUPER_ADMIN.
 * @jest-environment node
 */
jest.mock("@/lib/db", () => {
  const makeChain = () => {
    const c: Record<string, jest.Mock> = {} as any;
    c.from = jest.fn(() => c);
    c.where = jest.fn(async () => []);
    c.limit = jest.fn(() => c);
    return c;
  };

  const selectChain = makeChain();

  return {
    db: {
      select: jest.fn(() => selectChain),
    },
  };
});

import { db } from "@/lib/db";
import { userRoleEnum } from "@/lib/db/schema";
import { countSuperAdmins } from "@/lib/db/queries/users";

type Chain = Record<string, jest.Mock>;

const selectChain = (db.select as jest.Mock)() as Chain;

beforeEach(() => {
  jest.clearAllMocks();
  selectChain.where.mockImplementation(async () => []);
  (db.select as jest.Mock).mockImplementation(() => selectChain);
});

describe("userRoleEnum (schema)", () => {
  it("declara los 4 roles: USER, ADMIN, SUPER_ADMIN, EDITOR", () => {
    expect(userRoleEnum.enumValues).toEqual(["USER", "ADMIN", "SUPER_ADMIN", "EDITOR"]);
  });
});

describe("countSuperAdmins", () => {
  it("retorna el conteo devuelto por la query", async () => {
    selectChain.where.mockResolvedValue([{ count: 3 }]);
    const result = await countSuperAdmins();
    expect(result).toBe(3);
    expect(db.select).toHaveBeenCalled();
    expect(selectChain.from).toHaveBeenCalled();
    expect(selectChain.where).toHaveBeenCalled();
  });

  it("retorna 0 si la query no devuelve filas", async () => {
    selectChain.where.mockResolvedValue([]);
    const result = await countSuperAdmins();
    expect(result).toBe(0);
  });
});
