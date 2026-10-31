/**
 * Cliente mínimo de Vercel Blob REST (sin SDK — cero dependencias nuevas).
 * Contrato oficial (v1.x):
 *   PUT  /?pathname=…   → sube (x-content-type + x-add-random-suffix)
 *   POST /delete        → borra por url
 * BASE override vía BLOB_API_URL (dev). Sin `BLOB_READ_WRITE_TOKEN` →
 * `isBlobConfigured()` false y los endpoints responden 503.
 */

const DEFAULT_BASE = "https://blob.vercel-storage.com";
const API_VERSION = "12";

export interface BlobObject {
  url: string;
  downloadUrl: string;
  pathname: string;
  contentType: string;
}

export function isBlobConfigured(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN);
}

/** Slug seguro derivado del nombre original (solo para legibilidad del pathname). */
export function slugify(name: string): string {
  return (
    name
      .normalize("NFKD")
      .replace(/[^\w.-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80)
      .toLowerCase() || "file"
  );
}

function blobBase(): string {
  return (process.env.BLOB_API_URL || DEFAULT_BASE).replace(/\/$/, "");
}

function authHeaders(contentType?: string): Record<string, string> {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) throw new Error("BLOB_READ_WRITE_TOKEN no configurado");
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "x-api-version": API_VERSION,
  };
  if (contentType) headers["x-content-type"] = contentType;
  return headers;
}

const RETRYABLE = /unknown_error|service_unavailable|internal_server_error/i;

async function withRetry<T>(fn: () => Promise<T>, attempts = 2): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (i === attempts - 1 || !RETRYABLE.test(String(error))) throw error;
    }
  }
  throw lastError;
}

/** Sube un buffer con pathname fijado server-side (nunca el nombre del cliente). */
export async function blobPut(
  pathname: string,
  buffer: Buffer | ArrayBuffer,
  contentType: string
): Promise<BlobObject> {
  const url = `${blobBase()}/?pathname=${encodeURIComponent(pathname)}`;
  return withRetry(async () => {
    const res = await fetch(url, {
      method: "PUT",
      headers: { ...authHeaders(contentType), "x-add-random-suffix": "1" },
      body: buffer as BodyInit,
    });
    if (!res.ok) {
      throw new Error(
        `Blob upload failed (${res.status}): ${await res.text().catch(() => "")}`
      );
    }
    return (await res.json()) as BlobObject;
  });
}

/** Borra blobs por URL. No-op con lista vacía. */
export async function blobDelete(urls: string[]): Promise<void> {
  if (urls.length === 0) return;
  const url = `${blobBase()}/delete`;
  await withRetry(async () => {
    const res = await fetch(url, {
      method: "POST",
      headers: { ...authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ urls }),
    });
    if (!res.ok) {
      throw new Error(
        `Blob delete failed (${res.status}): ${await res.text().catch(() => "")}`
      );
    }
  });
}
