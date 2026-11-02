/**
 * Unit tests de los endpoints admin media (contract §5): guards, códigos
 * exactos (201/200/400/413/502/503) y rollback blob↔DB.
 * @/auth, queries, blob client y audit mockeados; guardAdmin real.
 * @jest-environment node
 */
jest.mock("@/auth", () => ({ auth: jest.fn() }));
jest.mock("@/lib/db/queries/files", () => ({
  createFile: jest.fn(),
  listFiles: jest.fn(),
  getFileById: jest.fn(),
  getFileBySha256: jest.fn(),
  deleteFile: jest.fn(),
}));
jest.mock("@/lib/blob/client", () => ({
  ...jest.requireActual("@/lib/blob/client"),
  isBlobConfigured: jest.fn(),
  blobPut: jest.fn(),
  blobDelete: jest.fn(),
}));
jest.mock("@/lib/audit/helpers", () => ({
  auditCreate: jest.fn(),
  auditDelete: jest.fn(),
  extractRequestContext: jest.fn(() => ({ ipAddress: "test", userAgent: "jest" })),
}));

import { auth } from "@/auth";
import {
  createFile,
  deleteFile,
  getFileById,
  getFileBySha256,
  listFiles,
} from "@/lib/db/queries/files";
import { blobDelete, blobPut, isBlobConfigured } from "@/lib/blob/client";
import { auditCreate, auditDelete } from "@/lib/audit/helpers";
import { MAX_MEDIA_BYTES } from "@/lib/validations/media";
import type { NextRequest } from "next/server";
import { GET, POST } from "@/app/api/admin/media/route";
import { DELETE } from "@/app/api/admin/media/[id]/route";

const authMock = auth as unknown as jest.Mock;
const createFileMock = createFile as unknown as jest.Mock;
const listFilesMock = listFiles as unknown as jest.Mock;
const getFileByIdMock = getFileById as unknown as jest.Mock;
const getFileBySha256Mock = getFileBySha256 as unknown as jest.Mock;
const deleteFileMock = deleteFile as unknown as jest.Mock;
const isBlobConfiguredMock = isBlobConfigured as unknown as jest.Mock;
const blobPutMock = blobPut as unknown as jest.Mock;
const blobDeleteMock = blobDelete as unknown as jest.Mock;
const auditCreateMock = auditCreate as unknown as jest.Mock;
const auditDeleteMock = auditDelete as unknown as jest.Mock;

const ADMIN_SESSION = {
  user: { id: "admin-user-id", email: "admin@test.local", role: "ADMIN", status: "ACTIVE" },
} as any;

const BLOB = {
  url: "https://b.vercel-storage.com/uuid-foto-abc.png",
  downloadUrl: "https://b.vercel-storage.com/uuid-foto-abc.png?download=1",
  pathname: "media/2026/10/uuid-foto-abc.png",
  contentType: "image/png",
};

const CREATED_FILE = {
  id: "file-uuid-1",
  filename: BLOB.pathname,
  originalName: "foto.png",
  mimeType: "image/png",
  sizeBytes: 123,
  storagePath: BLOB.pathname,
  blobUrl: BLOB.url,
  uploadedBy: "admin-user-id",
  createdAt: new Date(),
  updatedAt: new Date(),
};

function req(url: string, init?: RequestInit): NextRequest {
  return new Request(url, init) as unknown as NextRequest;
}

function uploadReq(file: File): NextRequest {
  const form = new FormData();
  form.append("file", file);
  return req("http://localhost/api/admin/media", { method: "POST", body: form });
}

function pngFile(name = "foto.png", bytes = 100): File {
  return new File([Buffer.alloc(bytes)], name, { type: "image/png" });
}

beforeEach(() => {
  jest.clearAllMocks();
  authMock.mockResolvedValue(ADMIN_SESSION);
  isBlobConfiguredMock.mockReturnValue(true);
  blobPutMock.mockResolvedValue(BLOB);
  blobDeleteMock.mockResolvedValue(undefined);
  listFilesMock.mockResolvedValue({ files: [], total: 0 });
  createFileMock.mockResolvedValue(CREATED_FILE as any);
  getFileBySha256Mock.mockResolvedValue(undefined); // sin duplicado por defecto
});

describe("GET /api/admin/media", () => {
  it("401 sin sesión (guardAdmin)", async () => {
    authMock.mockResolvedValue(null as any);
    const res = await GET(req("http://localhost/api/admin/media"));
    expect(res.status).toBe(401);
    expect(listFilesMock).not.toHaveBeenCalled();
  });

  it("200 {files,total} con query válida", async () => {
    listFilesMock.mockResolvedValue({ files: [CREATED_FILE] as any, total: 1 });
    const res = await GET(req("http://localhost/api/admin/media?limit=25&offset=5&search=a"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.total).toBe(1);
    expect(body.files).toHaveLength(1);
    expect(body.files[0]).toMatchObject({ id: CREATED_FILE.id, originalName: "foto.png" });
    expect(listFilesMock).toHaveBeenCalledWith({ limit: 25, offset: 5, search: "a" });
  });

  it("400 query inválida (Zod) con details", async () => {
    const res = await GET(req("http://localhost/api/admin/media?limit=999"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Query inválida");
    expect(body.details).toBeDefined();
  });
});

describe("POST /api/admin/media — códigos exactos", () => {
  it("401 sin sesión (guard antes que todo)", async () => {
    authMock.mockResolvedValue(null as any);
    const res = await POST(uploadReq(pngFile()));
    expect(res.status).toBe(401);
    expect(blobPutMock).not.toHaveBeenCalled();
  });

  it("503 si !isBlobConfigured() — sin llamar a blob", async () => {
    isBlobConfiguredMock.mockReturnValue(false);
    const res = await POST(uploadReq(pngFile()));
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toContain("BLOB_READ_WRITE_TOKEN");
    expect(blobPutMock).not.toHaveBeenCalled();
    expect(createFileMock).not.toHaveBeenCalled();
  });

  it("400 para MIME fuera de allowlist (SVG) ANTES de blob", async () => {
    const svg = new File([Buffer.alloc(10)], "x.svg", { type: "image/svg+xml" });
    const res = await POST(uploadReq(svg));
    expect(res.status).toBe(400);
    expect(blobPutMock).not.toHaveBeenCalled();
    expect(createFileMock).not.toHaveBeenCalled();
  });

  it("413 para >4 MB ANTES de blob", async () => {
    const big = new File([Buffer.alloc(MAX_MEDIA_BYTES + 1)], "big.png", { type: "image/png" });
    const res = await POST(uploadReq(big));
    expect(res.status).toBe(413);
    expect(blobPutMock).not.toHaveBeenCalled();
  });

  it("400 si falta el campo file", async () => {
    const form = new FormData();
    const res = await POST(req("http://localhost/api/admin/media", { method: "POST", body: form }));
    expect(res.status).toBe(400);
    expect(blobPutMock).not.toHaveBeenCalled();
  });

  it("502 si blobPut falla — SIN INSERT (nunca fila sin blob)", async () => {
    blobPutMock.mockRejectedValue(new Error("Blob upload failed (500): boom"));
    const res = await POST(uploadReq(pngFile()));
    expect(res.status).toBe(502);
    expect(createFileMock).not.toHaveBeenCalled();
  });

  it("500 + ROLLBACK blob si el INSERT falla", async () => {
    createFileMock.mockRejectedValue(new Error("db down"));
    const res = await POST(uploadReq(pngFile()));
    expect(res.status).toBe(500);
    expect(blobPutMock).toHaveBeenCalledTimes(1);
    expect(blobDeleteMock).toHaveBeenCalledWith([BLOB.url]);
    expect(auditCreateMock).not.toHaveBeenCalled();
  });

  it("201 {file} + auditCreate('uploaded_file', …)", async () => {
    const res = await POST(uploadReq(pngFile("Mi foto (1).png")));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.file.id).toBe(CREATED_FILE.id);
    expect(auditCreateMock).toHaveBeenCalledTimes(1);
    const [entityName, entityId, values, ctx] = auditCreateMock.mock.calls[0];
    expect(entityName).toBe("uploaded_file");
    expect(entityId).toBe(CREATED_FILE.id);
    expect(values).toMatchObject({ filename: BLOB.pathname, mimeType: "image/png" });
    expect(ctx.userId).toBe("admin-user-id");
    expect(blobDeleteMock).not.toHaveBeenCalled();
  });
});

describe("POST /api/admin/media — dedup forense (Fase Q)", () => {
  const EXISTING = {
    ...CREATED_FILE,
    sha256: "a".repeat(64),
    provenance: "TRUSTED",
    blobUrl: BLOB.url,
    createdAt: new Date("2026-10-30T10:00:00.000Z"),
  };

  it("409 DUPLICATE en pre-check ANTES de blobPut (mismo buffer ya subido)", async () => {
    getFileBySha256Mock.mockResolvedValue(EXISTING as any);
    const res = await POST(uploadReq(pngFile()));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe("DUPLICATE");
    expect(body.existingFile).toEqual({
      id: EXISTING.id,
      blobUrl: BLOB.url,
      originalName: "foto.png",
      createdAt: EXISTING.createdAt.toISOString(),
    });
    expect(blobPutMock).not.toHaveBeenCalled(); // nunca gasta storage en duplicado
    expect(createFileMock).not.toHaveBeenCalled();
    expect(auditCreateMock).not.toHaveBeenCalled();
  });

  it("23505 en el INSERT (race) → blobDelete + re-fetch + 409 DUPLICATE", async () => {
    const raceErr: any = new Error("duplicate key");
    raceErr.code = "23505";
    createFileMock.mockRejectedValue(raceErr);
    // pre-check MISS → race en INSERT → re-fetch HIT
    getFileBySha256Mock.mockResolvedValueOnce(undefined);
    getFileBySha256Mock.mockResolvedValue(EXISTING as any);

    const res = await POST(uploadReq(pngFile()));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe("DUPLICATE");
    expect(body.existingFile.id).toBe(EXISTING.id);
    expect(blobPutMock).toHaveBeenCalledTimes(1);
    expect(blobDeleteMock).toHaveBeenCalledWith([BLOB.url]); // rollback del blob recién subido
    expect(auditCreateMock).not.toHaveBeenCalled();
  });

  it("23505 pero re-fetch sin fila (borrado concurrente) → 500 (degradación DD3)", async () => {
    const raceErr: any = new Error("duplicate key");
    raceErr.code = "23505";
    createFileMock.mockRejectedValue(raceErr);
    getFileBySha256Mock.mockResolvedValue(undefined);

    const res = await POST(uploadReq(pngFile()));
    expect(res.status).toBe(500);
    expect(blobDeleteMock).toHaveBeenCalledWith([BLOB.url]);
  });

  it("auditCreate incluye sha256 y provenance en metadata", async () => {
    await POST(uploadReq(pngFile()));
    const [, , values] = auditCreateMock.mock.calls[0];
    expect(values).toMatchObject({
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      provenance: "UNVERIFIED",
    });
  });
});

describe("DELETE /api/admin/media/[id]", () => {
  const id = "file-uuid-1";
  const del = (request: NextRequest) => DELETE(request, { params: Promise.resolve({ id }) });

  it("401 sin sesión", async () => {
    authMock.mockResolvedValue(null as any);
    const res = await del(req(`http://localhost/api/admin/media/${id}`, { method: "DELETE" }));
    expect(res.status).toBe(401);
  });

  it("404 si no existe", async () => {
    getFileByIdMock.mockResolvedValue(undefined);
    const res = await del(req(`http://localhost/api/admin/media/${id}`, { method: "DELETE" }));
    expect(res.status).toBe(404);
    expect(blobDeleteMock).not.toHaveBeenCalled();
  });

  it("502 si blobDelete falla — fila intacta (deleteFile NO llamado)", async () => {
    getFileByIdMock.mockResolvedValue({ ...CREATED_FILE, blobUrl: BLOB.url } as any);
    blobDeleteMock.mockRejectedValue(new Error("red caída"));
    const res = await del(req(`http://localhost/api/admin/media/${id}`, { method: "DELETE" }));
    expect(res.status).toBe(502);
    expect(deleteFileMock).not.toHaveBeenCalled();
    expect(auditDeleteMock).not.toHaveBeenCalled();
  });

  it("200: borra blob → fila + auditDelete('uploaded_file', …)", async () => {
    getFileByIdMock.mockResolvedValue({ ...CREATED_FILE, blobUrl: BLOB.url } as any);
    deleteFileMock.mockResolvedValue(CREATED_FILE as any);
    const res = await del(req(`http://localhost/api/admin/media/${id}`, { method: "DELETE" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(blobDeleteMock).toHaveBeenCalledWith([BLOB.url]);
    expect(deleteFileMock).toHaveBeenCalledWith(id);
    expect(auditDeleteMock).toHaveBeenCalledWith(
      "uploaded_file",
      id,
      expect.objectContaining({ filename: BLOB.pathname }),
      expect.objectContaining({ userId: "admin-user-id" })
    );
  });

  it("200 sin blob (blobUrl null) — no toca storage", async () => {
    getFileByIdMock.mockResolvedValue({ ...CREATED_FILE, id, blobUrl: null } as any);
    deleteFileMock.mockResolvedValue({ ...CREATED_FILE, id, blobUrl: null } as any);
    const res = await del(req(`http://localhost/api/admin/media/${id}`, { method: "DELETE" }));
    expect(res.status).toBe(200);
    expect(blobDeleteMock).not.toHaveBeenCalled();
    expect(deleteFileMock).toHaveBeenCalledWith(id);
  });
});
