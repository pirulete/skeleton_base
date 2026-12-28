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

/**
 * Modo de acceso del store, auto-detectado.
 *
 * La API v12 asume `public` cuando no se envía `x-vercel-blob-access`, y un
 * store **privado** rechaza con 400 `Cannot use public access on a private
 * store`. El cliente no puede saber el modo de antemano (no hay env var ni
 * endpoint que lo diga), así que: se intenta el modo en memoria y, si el 400
 * es inequívoco, se corrige y se recuerda para el resto de la vida del
 * proceso. Cero configuración en dev y en Vercel; funciona con stores
 * públicos y privados.
 *
 * Solo corrige de `public → private` (el orden importa: el default histórico
 * era público, así que solo ese caso produce el 400 conocido).
 */
let accessMode: "public" | "private" = "public";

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

  const put = () =>
    withRetry(async () => {
      const res = await fetch(url, {
        method: "PUT",
        headers: {
          ...authHeaders(contentType),
          "x-add-random-suffix": "1",
          "x-vercel-blob-access": accessMode,
        },
        body: buffer as BodyInit,
      });
      if (!res.ok) {
        throw new Error(
          `Blob upload failed (${res.status}): ${await res.text().catch(() => "")}`
        );
      }
      return (await res.json()) as BlobObject;
    });

  try {
    return await put();
  } catch (error) {
    // 400 inequívoco de store privado → corrige el modo y reintenta UNA vez.
    // El memo vive por proceso: en serverless solo la primera invocación paga
    // el 400, y el resto entra directo en `private`.
    if (accessMode === "public" && /private store/i.test(String(error))) {
      accessMode = "private";
      return await put();
    }
    throw error;
  }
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
