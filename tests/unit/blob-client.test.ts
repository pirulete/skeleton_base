/**
 * Unit tests del cliente Blob REST (fetch mockeado).
 * Cubre: isBlobConfigured, blobPut (URL/pathname + headers + retry), blobDelete
 * (payload + no-op), override BLOB_API_URL y ausencia de token.
 * @jest-environment node
 */
import {
  blobDelete,
  blobPut,
  isBlobConfigured,
} from "@/lib/blob/client";

const ORIGINAL_ENV = { ...process.env };

function jsonRes(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

beforeEach(() => {
  process.env = { ...ORIGINAL_ENV };
  delete process.env.BLOB_READ_WRITE_TOKEN;
  delete process.env.BLOB_API_URL;
  global.fetch = jest.fn();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("isBlobConfigured", () => {
  it("false sin token, true con token (vacío → false)", () => {
    expect(isBlobConfigured()).toBe(false);
    process.env.BLOB_READ_WRITE_TOKEN = "";
    expect(isBlobConfigured()).toBe(false);
    process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_test";
    expect(isBlobConfigured()).toBe(true);
  });
});

describe("blobPut", () => {
  const buffer = Buffer.from("fake-image");

  it("lanza sin token (503 aguas abajo, nunca fetch)", async () => {
    await expect(blobPut("media/2026/10/x.png", buffer, "image/png")).rejects.toThrow(
      "BLOB_READ_WRITE_TOKEN no configurado"
    );
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("PUT con pathname fijado + x-api-version: 12 + x-add-random-suffix + x-content-type", async () => {
    process.env.BLOB_READ_WRITE_TOKEN = "tok";
    const blob = { url: "https://b.vercel-storage.com/x-abc.png", downloadUrl: "d", pathname: "x-abc.png", contentType: "image/png" };
    (global.fetch as jest.Mock).mockResolvedValue(jsonRes(blob));

    const result = await blobPut("media/2026/10/uuid-foto.png", buffer, "image/png");

    expect(result.url).toBe(blob.url);
    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe(
      `https://blob.vercel-storage.com/?pathname=${encodeURIComponent("media/2026/10/uuid-foto.png")}`
    );
    expect(init.method).toBe("PUT");
    expect(init.headers).toMatchObject({
      Authorization: "Bearer tok",
      "x-api-version": "12",
      "x-add-random-suffix": "1",
      "x-content-type": "image/png",
    });
  });

  it("override BLOB_API_URL cambia la base del PUT (dev)", async () => {
    process.env.BLOB_READ_WRITE_TOKEN = "tok";
    process.env.BLOB_API_URL = "http://127.0.0.1:8787/";
    (global.fetch as jest.Mock).mockResolvedValue(jsonRes({ url: "u", downloadUrl: "d", pathname: "p", contentType: "image/png" }));

    await blobPut("a.png", buffer, "image/png");

    const [url] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe("http://127.0.0.1:8787/?pathname=a.png");
  });

  it("5xx retryable reintenta 1 vez y luego resuelve", async () => {
    process.env.BLOB_READ_WRITE_TOKEN = "tok";
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce(jsonRes({ error: "internal_server_error" }, 500))
      .mockResolvedValueOnce(jsonRes({ url: "u", downloadUrl: "d", pathname: "p", contentType: "image/png" }));

    const result = await blobPut("a.png", buffer, "image/png");

    expect(result.url).toBe("u");
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it("4xx NO reintenta (1 fetch y lanza)", async () => {
    process.env.BLOB_READ_WRITE_TOKEN = "tok";
    (global.fetch as jest.Mock).mockResolvedValue(jsonRes({ error: "forbidden" }, 403));

    await expect(blobPut("a.png", buffer, "image/png")).rejects.toThrow(
      "Blob upload failed (403)"
    );
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});

describe("blobDelete", () => {
  it("no-op con lista vacía (sin fetch)", async () => {
    await blobDelete([]);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("POST /delete con {urls} y Bearer token", async () => {
    process.env.BLOB_READ_WRITE_TOKEN = "tok";
    (global.fetch as jest.Mock).mockResolvedValue(jsonRes({ deleted: ["u1"] }));

    await blobDelete(["https://b.vercel-storage.com/a.png"]);

    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe("https://blob.vercel-storage.com/delete");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({
      Authorization: "Bearer tok",
      "Content-Type": "application/json",
    });
    expect(JSON.parse(init.body)).toEqual({ urls: ["https://b.vercel-storage.com/a.png"] });
  });

  it("5xx retryable reintenta y 4xx no", async () => {
    process.env.BLOB_READ_WRITE_TOKEN = "tok";
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce(jsonRes({ error: "service_unavailable" }, 503))
      .mockResolvedValueOnce(jsonRes({ deleted: [] }));
    await blobDelete(["u"]);
    expect(global.fetch).toHaveBeenCalledTimes(2);

    (global.fetch as jest.Mock).mockReset().mockResolvedValue(jsonRes({ error: "bad" }, 400));
    await expect(blobDelete(["u"])).rejects.toThrow("Blob delete failed (400)");
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});
