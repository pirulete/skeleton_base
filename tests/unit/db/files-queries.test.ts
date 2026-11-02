/**
 * Unit tests de queries de archivos media (uploaded_files) con db mockeado.
 * Cubre: createFile (values + returning), listFiles (paginado + search ILIKE),
 * getFileById (findFirst), deleteFile (delete + returning).
 * @jest-environment node
 */
jest.mock("@/lib/db", () => {
  const makeChain = () => {
    const c: Record<string, jest.Mock> = {} as any;
    c.from = jest.fn(() => c);
    c.where = jest.fn(() => c);
    c.values = jest.fn(() => c);
    c.returning = jest.fn(async () => []);
    return c;
  };

  const insertChain = makeChain();
  const deleteChain = makeChain();

  return {
    db: {
      query: {
        uploadedFiles: { findMany: jest.fn(), findFirst: jest.fn() },
      },
      insert: jest.fn(() => insertChain),
      select: jest.fn(() => {
        const c: Record<string, jest.Mock> = {} as any;
        c.from = jest.fn(() => c);
        c.where = jest.fn(async () => [{ count: 0 }]);
        return c;
      }),
      delete: jest.fn(() => deleteChain),
    },
  };
});

import { db } from "@/lib/db";
import { createFile, listFiles, getFileById, getFileBySha256, deleteFile } from "@/lib/db/queries/files";

type Chain = Record<string, jest.Mock>;

const insertChain = (db.insert as jest.Mock)() as Chain;
const deleteChain = (db.delete as jest.Mock)() as Chain;

function resetChain(c: Chain) {
  for (const m of ["from", "where", "values"]) {
    (c[m] as jest.Mock).mockImplementation(() => c);
  }
  c.returning.mockImplementation(async () => []);
}

beforeEach(() => {
  jest.clearAllMocks();
  resetChain(insertChain);
  resetChain(deleteChain);
  (db.insert as jest.Mock).mockImplementation(() => insertChain);
  (db.delete as jest.Mock).mockImplementation(() => deleteChain);
});

const baseFile = {
  id: "f1",
  filename: "file.png",
  originalName: "photo.png",
  mimeType: "image/png",
  sizeBytes: 1024,
  storagePath: "media/2026/10/f1-file",
  blobUrl: "https://xxx.public.blob.vercel-storage.com/f1-file",
  uploadedBy: "u1",
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("createFile", () => {
  it("inserta los metadatos y retorna la fila", async () => {
    insertChain.returning.mockResolvedValue([baseFile]);
    const values: any[] = [];
    (insertChain.values as jest.Mock).mockImplementation((v: any) => {
      values.push(v);
      return insertChain;
    });

    const result = await createFile({
      filename: baseFile.filename,
      originalName: baseFile.originalName,
      mimeType: baseFile.mimeType,
      sizeBytes: baseFile.sizeBytes,
      storagePath: baseFile.storagePath,
      blobUrl: baseFile.blobUrl,
      uploadedBy: baseFile.uploadedBy,
    });

    expect(result).toEqual(baseFile);
    expect(values[0]).toMatchObject({
      filename: "file.png",
      originalName: "photo.png",
      mimeType: "image/png",
      sizeBytes: 1024,
      uploadedBy: "u1",
    });
  });

  it("normaliza uploadedBy ausente a null", async () => {
    insertChain.returning.mockResolvedValue([{ ...baseFile, uploadedBy: null }]);
    const values: any[] = [];
    (insertChain.values as jest.Mock).mockImplementation((v: any) => {
      values.push(v);
      return insertChain;
    });

    await createFile({
      filename: "f.png",
      originalName: "f.png",
      mimeType: "image/png",
      sizeBytes: 1,
    });

    expect(values[0].uploadedBy).toBeNull();
    expect(values[0].storagePath).toBeNull();
    expect(values[0].blobUrl).toBeNull();
  });

  it("Fase Q: persiste los campos forenses cuando vienen poblados", async () => {
    insertChain.returning.mockResolvedValue([{ ...baseFile }]);
    const values: any[] = [];
    (insertChain.values as jest.Mock).mockImplementation((v: any) => {
      values.push(v);
      return insertChain;
    });
    const takenAt = new Date("2026-10-28T15:04:05.000Z");

    await createFile({
      filename: "f.jpg",
      originalName: "f.jpg",
      mimeType: "image/jpeg",
      sizeBytes: 10,
      sha256: "a".repeat(64),
      exifLat: -33.4489,
      exifLng: -70.6693,
      exifTakenAt: takenAt,
      provenance: "TRUSTED",
    });

    expect(values[0]).toMatchObject({
      sha256: "a".repeat(64),
      exifLat: -33.4489,
      exifLng: -70.6693,
      exifTakenAt: takenAt,
      provenance: "TRUSTED",
    });
  });

  it("Fase Q: retrocompat — defaults null/'UNVERIFIED' sin campos forenses", async () => {
    insertChain.returning.mockResolvedValue([{ ...baseFile }]);
    const values: any[] = [];
    (insertChain.values as jest.Mock).mockImplementation((v: any) => {
      values.push(v);
      return insertChain;
    });

    await createFile({
      filename: "f.png",
      originalName: "f.png",
      mimeType: "image/png",
      sizeBytes: 1,
    });

    expect(values[0].sha256).toBeNull();
    expect(values[0].exifLat).toBeNull();
    expect(values[0].exifLng).toBeNull();
    expect(values[0].exifTakenAt).toBeNull();
    expect(values[0].provenance).toBe("UNVERIFIED");
  });
});

describe("listFiles", () => {
  it("pagina con limit/offset y retorna files + total", async () => {
    (db.query.uploadedFiles.findMany as jest.Mock).mockResolvedValue([baseFile]);
    (db.select as jest.Mock).mockImplementation(() => {
      const c: any = {};
      c.from = jest.fn(() => c);
      c.where = jest.fn(async () => [{ count: 1 }]);
      return c;
    });

    const result = await listFiles({ limit: 50, offset: 0 });

    expect(result.total).toBe(1);
    expect(result.files).toHaveLength(1);
    const args = (db.query.uploadedFiles.findMany as jest.Mock).mock.calls[0][0];
    expect(args.limit).toBe(50);
    expect(args.offset).toBe(0);
  });

  it("recorta limit a [1..100] y offset a >=0", async () => {
    (db.query.uploadedFiles.findMany as jest.Mock).mockResolvedValue([]);
    (db.select as jest.Mock).mockImplementation(() => {
      const c: any = {};
      c.from = jest.fn(() => c);
      c.where = jest.fn(async () => [{ count: 0 }]);
      return c;
    });

    await listFiles({ limit: 999, offset: -5 });
    const args = (db.query.uploadedFiles.findMany as jest.Mock).mock.calls[0][0];
    expect(args.limit).toBe(100);
    expect(args.offset).toBe(0);
  });

  it("aplica filtro ILIKE sobre originalName con search", async () => {
    (db.query.uploadedFiles.findMany as jest.Mock).mockResolvedValue([]);
    (db.select as jest.Mock).mockImplementation(() => {
      const c: any = {};
      c.from = jest.fn(() => c);
      c.where = jest.fn(async () => [{ count: 0 }]);
      return c;
    });

    await listFiles({ search: "logo" });
    const args = (db.query.uploadedFiles.findMany as jest.Mock).mock.calls[0][0];
    expect(args.where).toBeDefined();
  });
});

describe("getFileById", () => {
  it("retorna el archivo por id", async () => {
    (db.query.uploadedFiles.findFirst as jest.Mock).mockResolvedValue(baseFile);
    expect(await getFileById("f1")).toEqual(baseFile);
  });

  it("retorna undefined si no existe", async () => {
    (db.query.uploadedFiles.findFirst as jest.Mock).mockResolvedValue(undefined);
    expect(await getFileById("nope")).toBeUndefined();
  });
});

describe("getFileBySha256 (dedup forense)", () => {
  it("retorna el archivo con el mismo hash", async () => {
    (db.query.uploadedFiles.findFirst as jest.Mock).mockResolvedValue(baseFile);
    expect(await getFileBySha256("a".repeat(64))).toEqual(baseFile);
    expect(db.query.uploadedFiles.findFirst).toHaveBeenCalledTimes(1);
  });

  it("retorna undefined si el hash es nuevo (sin duplicado)", async () => {
    (db.query.uploadedFiles.findFirst as jest.Mock).mockResolvedValue(undefined);
    expect(await getFileBySha256("b".repeat(64))).toBeUndefined();
  });
});

describe("deleteFile", () => {
  it("borra la fila y retorna el registro borrado", async () => {
    deleteChain.returning.mockResolvedValue([baseFile]);
    expect(await deleteFile("f1")).toEqual(baseFile);
    expect(db.delete).toHaveBeenCalled();
  });

  it("retorna undefined si la fila no existe", async () => {
    deleteChain.returning.mockResolvedValue([]);
    expect(await deleteFile("nope")).toBeUndefined();
  });
});
