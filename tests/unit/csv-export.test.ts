/**
 * Unit — Exportación CSV de listados (fix Fase 2.4).
 * Cubre escape de campos, buildCsv y downloadCsvPaged (paginación completa +
 * descarga con BOM + corte seguro).
 * @jest-environment jsdom
 */
import { buildCsv, downloadCsvPaged, escapeCsvField } from "@/lib/utils";

let capturedBlob: Blob | null = null;
/** Texto EXACTO pasado al constructor de Blob — incluye el BOM, que la lectura
 * del Blob decodifica y descarta (por eso no se lee con .text()). */
let capturedRaw = "";
let capturedType = "";

/** jsdom no expone createObjectURL → se instala el mock a mano. */
const urlApi = URL as unknown as {
  createObjectURL: (obj: Blob | MediaSource) => string;
  revokeObjectURL: (obj: string) => void;
};
const originalCreateObjectURL = urlApi.createObjectURL;
const originalRevokeObjectURL = urlApi.revokeObjectURL;
const originalAnchorClick = HTMLAnchorElement.prototype.click;
const OriginalBlob = globalThis.Blob;

beforeEach(() => {
  capturedBlob = null;
  capturedRaw = "";
  capturedType = "";
  globalThis.Blob = class extends OriginalBlob {
    constructor(parts: BlobPart[] = [], options?: BlobPropertyBag) {
      super(parts, options);
      capturedRaw = parts.map((p) => (typeof p === "string" ? p : String(p))).join("");
      capturedType = options?.type ?? "";
    }
  } as typeof Blob;
  urlApi.createObjectURL = ((obj: Blob | MediaSource) => {
    capturedBlob = obj as Blob;
    return "blob:mock";
  }) as typeof URL.createObjectURL;
  urlApi.revokeObjectURL = (() => undefined) as typeof URL.revokeObjectURL;
  HTMLAnchorElement.prototype.click = () => undefined;
});

afterEach(() => {
  globalThis.Blob = OriginalBlob;
  urlApi.createObjectURL = originalCreateObjectURL;
  urlApi.revokeObjectURL = originalRevokeObjectURL;
  HTMLAnchorElement.prototype.click = originalAnchorClick;
  jest.restoreAllMocks();
});

describe("escapeCsvField", () => {
  it("sin delimitadores queda igual", () => {
    expect(escapeCsvField("hola")).toBe("hola");
    expect(escapeCsvField(42)).toBe("42");
  });

  it("coma, comillas y saltos de línea → entrecomillado con comillas duplicadas", () => {
    expect(escapeCsvField("a,b")).toBe('"a,b"');
    expect(escapeCsvField('dijo "hola"')).toBe('"dijo ""hola"""');
    expect(escapeCsvField("línea1\nlínea2")).toBe('"línea1\nlínea2"');
  });
});

describe("buildCsv", () => {
  it("una línea de headers + una por fila", () => {
    expect(buildCsv(["A", "B"], [["1", "2"], ["3", "4"]])).toBe("A,B\n1,2\n3,4");
  });

  it("solo headers cuando no hay filas", () => {
    expect(buildCsv(["A", "B"], [])).toBe("A,B");
  });
});

describe("downloadCsvPaged", () => {
  type Item = { name: string };
  const headers = ["Nombre"];
  const toRow = (i: Item) => [i.name];

  function pageFetcher(pages: Record<number, { items: Item[]; total: number }>) {
    return jest.fn(async (offset: number) => pages[offset] ?? { items: [], total: 0 });
  }

  it("pagina hasta cubrir el total y descarga un único CSV con BOM", async () => {
    const fetchPage = pageFetcher({
      0: { items: [{ name: "a" }, { name: "b" }], total: 5 },
      100: { items: [{ name: "c" }, { name: "d" }], total: 5 },
      200: { items: [{ name: "e" }], total: 5 },
    });

    const count = await downloadCsvPaged("out.csv", headers, toRow, fetchPage);

    expect(count).toBe(5);
    expect(fetchPage).toHaveBeenCalledTimes(3);
    expect(fetchPage).toHaveBeenNthCalledWith(1, 0);
    expect(fetchPage).toHaveBeenNthCalledWith(2, 100);
    expect(fetchPage).toHaveBeenNthCalledWith(3, 200);

    expect(capturedBlob).not.toBeNull();
    expect(capturedType).toBe("text/csv;charset=utf-8;");
    expect(capturedRaw).toBe("﻿Nombre\na\nb\nc\nd\ne");
  });

  it("página vacía desde el inicio → solo headers, 1 request", async () => {
    const fetchPage = pageFetcher({});
    const count = await downloadCsvPaged("empty.csv", headers, toRow, fetchPage);
    expect(count).toBe(0);
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(capturedRaw).toBe("﻿Nombre");
  });

  it("si una página no cubre el total pero viene vacía, corta (sin loop infinito)", async () => {
    // total mentiroso: nunca se alcanza → el corte es items.length === 0
    const fetchPage = jest.fn(async (offset: number) =>
      offset === 0 ? { items: [{ name: "a" }], total: 999 } : { items: [], total: 999 }
    );
    const count = await downloadCsvPaged("loop.csv", headers, toRow, fetchPage);
    expect(count).toBe(1);
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it("propaga el error del fetch (el botón muestra el fallo)", async () => {
    const fetchPage = jest.fn(async () => {
      throw new Error("HTTP 500");
    });
    await expect(downloadCsvPaged("err.csv", headers, toRow, fetchPage)).rejects.toThrow(
      "HTTP 500"
    );
    expect(capturedBlob).toBeNull();
  });
});
