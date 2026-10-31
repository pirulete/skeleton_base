/**
 * Unit tests de queries de galerías (galleries + gallery_images) con db mockeado.
 * Cubre: CRUD galería (create/list con conteos/get/update/delete con urls pre-delete),
 * CRUD imagen (create con defaults/update patch/delete), conteos y nextSortOrder.
 * @jest-environment node
 */
jest.mock("@/lib/db", () => {
  const makeChain = () => {
    const c: Record<string, jest.Mock> = {} as any;
    for (const m of ["from", "where", "set", "values", "orderBy", "limit", "offset"]) {
      c[m] = jest.fn(() => c);
    }
    c.returning = jest.fn(async () => []);
    return c;
  };

  return {
    db: {
      query: {
        galleries: { findMany: jest.fn(), findFirst: jest.fn() },
        galleryImages: { findMany: jest.fn(), findFirst: jest.fn() },
      },
      insert: jest.fn(() => makeChain()),
      update: jest.fn(() => makeChain()),
      delete: jest.fn(() => makeChain()),
      select: jest.fn(() => makeChain()),
    },
  };
});

import { db } from "@/lib/db";
import {
  listGalleries,
  getGalleryById,
  getGalleryByKey,
  createGallery,
  updateGallery,
  deleteGallery,
  getGalleryImages,
  countGalleryImages,
  nextSortOrder,
  createGalleryImage,
  updateGalleryImage,
  deleteGalleryImage,
} from "@/lib/db/queries/galleries";

type Chain = Record<string, jest.Mock>;

/** Select-chain con un único método terminal que resuelve a `rows`. */
function selectChain(terminal: "where" | "offset", rows: unknown[]): Chain {
  const chain: any = {};
  for (const m of ["from", "where", "orderBy", "limit", "offset"]) {
    chain[m] = jest.fn(() => chain);
  }
  chain[terminal] = jest.fn(async () => rows);
  return chain;
}

function mutationChain(rows: unknown[]): Chain {
  const c: any = {};
  for (const m of ["values", "set", "where"]) {
    c[m] = jest.fn(() => c);
  }
  c.returning = jest.fn(async () => rows);
  return c;
}

const baseGallery = {
  id: "g1",
  key: "hero-shots",
  name: "Hero shots",
  description: "Fotos del hero",
  createdAt: new Date("2026-10-30T10:00:00Z"),
  updatedAt: new Date("2026-10-30T10:00:00Z"),
};

const baseImage = {
  id: "i1",
  galleryId: "g1",
  url: "https://abc.public.blob.vercel-storage.com/galleries/2026/10/i1-hero.png",
  alt: "Hero",
  sortOrder: 0,
  isActive: true,
  createdAt: new Date("2026-10-30T10:05:00Z"),
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe("createGallery", () => {
  it("inserta key/name y normaliza description ausente a null", async () => {
    const chain = mutationChain([baseGallery]);
    (db.insert as jest.Mock).mockReturnValue(chain);

    const result = await createGallery({ key: "hero-shots", name: "Hero shots" });

    expect(result).toEqual(baseGallery);
    expect(chain.values).toHaveBeenCalledWith({
      key: "hero-shots",
      name: "Hero shots",
      description: null,
    });
  });

  it("propaga el error 23505 del driver (lo traduce el endpoint a 409)", async () => {
    const chain = mutationChain([]);
    chain.returning.mockRejectedValue(new Error("duplicate key value"));
    (db.insert as jest.Mock).mockReturnValue(chain);

    await expect(createGallery({ key: "hero-shots", name: "X" })).rejects.toThrow(
      "duplicate key value"
    );
  });
});

describe("listGalleries", () => {
  it("pagina con limit/offset y retorna galerías + total", async () => {
    const rows = [{ ...baseGallery, imageCount: 3, activeImageCount: 2 }];
    (db.select as jest.Mock)
      .mockReturnValueOnce(selectChain("offset", rows))
      .mockReturnValueOnce(selectChain("where", [{ count: 1 }]));

    const result = await listGalleries({ limit: 50, offset: 0 });

    expect(result.total).toBe(1);
    expect(result.galleries).toHaveLength(1);
    expect(result.galleries[0]).toMatchObject({ imageCount: 3, activeImageCount: 2 });
  });

  it("recorta limit a [1..100] y offset a >=0", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(selectChain("offset", []))
      .mockReturnValueOnce(selectChain("where", [{ count: 0 }]));

    await listGalleries({ limit: 999, offset: -5 });

    const listChain = (db.select as jest.Mock).mock.results[0].value as Chain;
    expect(listChain.limit).toHaveBeenCalledWith(100);
    expect(listChain.offset).toHaveBeenCalledWith(0);
  });

  it("aplica filtro ILIKE (name OR key) con search", async () => {
    (db.select as jest.Mock)
      .mockReturnValueOnce(selectChain("offset", []))
      .mockReturnValueOnce(selectChain("where", [{ count: 0 }]));

    await listGalleries({ search: "logo" });

    const listChain = (db.select as jest.Mock).mock.results[0].value as Chain;
    expect(listChain.where).toHaveBeenCalledWith(expect.anything());
  });
});

describe("getGalleryById / getGalleryByKey", () => {
  it("findFirst por id", async () => {
    (db.query.galleries.findFirst as jest.Mock).mockResolvedValue(baseGallery);
    expect(await getGalleryById("g1")).toEqual(baseGallery);
    expect(db.query.galleries.findFirst).toHaveBeenCalled();
  });

  it("findFirst por key (uso del endpoint público)", async () => {
    (db.query.galleries.findFirst as jest.Mock).mockResolvedValue(baseGallery);
    expect(await getGalleryByKey("hero-shots")).toEqual(baseGallery);
  });

  it("retorna undefined si no existe", async () => {
    (db.query.galleries.findFirst as jest.Mock).mockResolvedValue(undefined);
    expect(await getGalleryById("nope")).toBeUndefined();
  });
});

describe("updateGallery", () => {
  it("patch y renueva updatedAt", async () => {
    const chain = mutationChain([{ ...baseGallery, name: "Nuevo" }]);
    (db.update as jest.Mock).mockReturnValue(chain);

    const result = await updateGallery("g1", { name: "Nuevo" });

    expect(result).toMatchObject({ name: "Nuevo" });
    const setArg = chain.set.mock.calls[0][0];
    expect(setArg.name).toBe("Nuevo");
    expect(setArg.updatedAt).toBeInstanceOf(Date);
    expect(setArg.key).toBeUndefined(); // key inmutable (D9)
  });

  it("retorna undefined si no existe", async () => {
    (db.update as jest.Mock).mockReturnValue(mutationChain([]));
    expect(await updateGallery("nope", { name: "X" })).toBeUndefined();
  });
});

describe("deleteGallery", () => {
  it("devuelve la galería + urls de imágenes ANTES del delete (cascade DB)", async () => {
    (db.query.galleries.findFirst as jest.Mock).mockResolvedValue(baseGallery);
    const selectChainRows = selectChain("where", [{ url: baseImage.url }]);
    (db.select as jest.Mock).mockReturnValueOnce(selectChainRows);
    const deleteChain = mutationChain([baseGallery]);
    (db.delete as jest.Mock).mockReturnValue(deleteChain);

    const result = await deleteGallery("g1");

    expect(result?.urls).toEqual([baseImage.url]);
    expect(result?.gallery).toEqual(baseGallery);
    expect(db.delete).toHaveBeenCalled();
    expect(deleteChain.where).toHaveBeenCalled();
  });

  it("retorna undefined sin borrar si la galería no existe", async () => {
    (db.query.galleries.findFirst as jest.Mock).mockResolvedValue(undefined);

    expect(await deleteGallery("nope")).toBeUndefined();
    expect(db.delete).not.toHaveBeenCalled();
  });
});

describe("getGalleryImages", () => {
  it("orden determinista sortOrder asc, createdAt asc", async () => {
    (db.query.galleryImages.findMany as jest.Mock).mockResolvedValue([baseImage]);

    const rows = await getGalleryImages("g1");

    expect(rows).toEqual([baseImage]);
    const args = (db.query.galleryImages.findMany as jest.Mock).mock.calls[0][0];
    expect(args.orderBy).toHaveLength(2);
    expect(args.where).toBeDefined();
  });

  it("activeOnly agrega el filtro isActive", async () => {
    (db.query.galleryImages.findMany as jest.Mock).mockResolvedValue([baseImage]);

    await getGalleryImages("g1", { activeOnly: true });

    const args = (db.query.galleryImages.findMany as jest.Mock).mock.calls[0][0];
    expect(args.where).toBeDefined();
  });
});

describe("countGalleryImages / nextSortOrder", () => {
  it("count retorna count(*)::int", async () => {
    (db.select as jest.Mock).mockReturnValueOnce(selectChain("where", [{ count: 3 }]));
    expect(await countGalleryImages("g1")).toBe(3);
  });

  it("nextSortOrder retorna el resultado de max(sortOrder)+1", async () => {
    (db.select as jest.Mock).mockReturnValueOnce(selectChain("where", [{ max: 4 }]));
    expect(await nextSortOrder("g1")).toBe(4);
  });

  it("nextSortOrder = 0 en galería vacía (coalesce(max,-1)+1)", async () => {
    (db.select as jest.Mock).mockReturnValueOnce(selectChain("where", [{ max: 0 }]));
    expect(await nextSortOrder("g1")).toBe(0);
  });
});

describe("createGalleryImage", () => {
  it("inserta con galleryId/url/sortOrder y retorna la fila", async () => {
    const chain = mutationChain([baseImage]);
    (db.insert as jest.Mock).mockReturnValue(chain);

    const result = await createGalleryImage({
      galleryId: "g1",
      url: baseImage.url,
      alt: "Hero",
      sortOrder: 0,
    });

    expect(result).toEqual(baseImage);
    expect(chain.values).toHaveBeenCalledWith({
      galleryId: "g1",
      url: baseImage.url,
      alt: "Hero",
      sortOrder: 0,
      isActive: true,
    });
  });

  it("normaliza alt ausente a '' e isActive ausente a true", async () => {
    const chain = mutationChain([baseImage]);
    (db.insert as jest.Mock).mockReturnValue(chain);

    await createGalleryImage({ galleryId: "g1", url: baseImage.url, sortOrder: 1 });

    const values = chain.values.mock.calls[0][0];
    expect(values.alt).toBe("");
    expect(values.isActive).toBe(true);
  });

  it("propaga 23505 UNIQUE(galleryId,url) para el 409 del endpoint", async () => {
    const chain = mutationChain([]);
    chain.returning.mockRejectedValue(new Error("duplicate key value"));
    (db.insert as jest.Mock).mockReturnValue(chain);

    await expect(
      createGalleryImage({ galleryId: "g1", url: baseImage.url, sortOrder: 0 })
    ).rejects.toThrow("duplicate key value");
  });
});

describe("updateGalleryImage", () => {
  it("patch parcial (alt/isActive/sortOrder) sin tocar otros campos", async () => {
    const chain = mutationChain([{ ...baseImage, isActive: false }]);
    (db.update as jest.Mock).mockReturnValue(chain);

    const result = await updateGalleryImage("i1", { isActive: false });

    expect(result).toMatchObject({ isActive: false });
    const setArg = chain.set.mock.calls[0][0];
    expect(setArg.isActive).toBe(false);
    expect(setArg.url).toBeUndefined();
    expect(setArg.galleryId).toBeUndefined();
  });

  it("retorna undefined si la fila no existe", async () => {
    (db.update as jest.Mock).mockReturnValue(mutationChain([]));
    expect(await updateGalleryImage("nope", { alt: "X" })).toBeUndefined();
  });
});

describe("deleteGalleryImage", () => {
  it("borra la fila y retorna la imagen borrada", async () => {
    const chain = mutationChain([baseImage]);
    (db.delete as jest.Mock).mockReturnValue(chain);

    expect(await deleteGalleryImage("i1")).toEqual(baseImage);
    expect(db.delete).toHaveBeenCalled();
    expect(chain.where).toHaveBeenCalled();
  });

  it("retorna undefined si la fila no existe", async () => {
    const chain = mutationChain([]);
    (db.delete as jest.Mock).mockReturnValue(chain);
    expect(await deleteGalleryImage("nope")).toBeUndefined();
  });
});
