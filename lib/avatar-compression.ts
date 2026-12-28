/**
 * Compresión client-side del avatar (fix Fase 2.5) — 100% en el navegador,
 * sin sharp ni deps nativas. Canvas API → JPEG ≤150×150px (cover centrado),
 * calidad 0.8 con fallback a 0.6 si supera 30KB. El servidor NUNCA procesa
 * imagen: solo valida tipo/tamaño del archivo que llega ya comprimido.
 */

const MAX_SOURCE_SIZE = 10 * 1024 * 1024; // 10MB — rechazo antes del canvas
const TARGET_SIZE = 150; // px
const TARGET_KB = 30 * 1024; // 30KB — umbral de calidad
const ALLOWED_MIME = ["image/jpeg", "image/png", "image/webp"];

function isImageFile(file: File): boolean {
  return ALLOWED_MIME.includes(file.type);
}

async function loadImageFromFile(file: File): Promise<HTMLImageElement | ImageBitmap> {
  // createImageBitmap es más eficiente; fallback Image para WebKit viejo.
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file);
    } catch {
      // fall through al fallback
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("No se pudo cargar la imagen"));
    });
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Recorta centrado (object-fit: cover) al cuadrado objetivo. */
function drawCoverCenter(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | ImageBitmap,
  target: number
): void {
  const srcW = img.width;
  const srcH = img.height;
  const ratio = Math.max(srcW, srcH) / target;
  const cropW = Math.min(srcW, target * ratio);
  const cropH = Math.min(srcH, target * ratio);
  const sx = (srcW - cropW) / 2;
  const sy = (srcH - cropH) / 2;
  ctx.drawImage(img, sx, sy, cropW, cropH, 0, 0, target, target);
}

function encodeJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("No se pudo generar la imagen JPEG"));
    }, "image/jpeg", quality);
  });
}

/**
 * Comprime a JPEG ≤150×150px con cover centrado.
 * - Rechaza no-imágenes y >10MB.
 * - Si el JPEG (0.8) supera 30KB, re-encoda con 0.6.
 * - Si aún excede, se devuelve igual (el server limita a 100KB).
 */
export async function compressAvatar(file: File): Promise<Blob> {
  if (!isImageFile(file)) {
    throw new Error("El archivo debe ser una imagen JPG, PNG o WebP");
  }
  if (file.size > MAX_SOURCE_SIZE) {
    throw new Error("La imagen es demasiado grande (máx 10MB)");
  }

  const img = await loadImageFromFile(file);
  const canvas = document.createElement("canvas");
  canvas.width = TARGET_SIZE;
  canvas.height = TARGET_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas no soportado en este navegador");
  drawCoverCenter(ctx, img, TARGET_SIZE);

  let blob = await encodeJpeg(canvas, 0.8);
  if (blob.size > TARGET_KB) {
    blob = await encodeJpeg(canvas, 0.6);
  }
  return blob;
}
