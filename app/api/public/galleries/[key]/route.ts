import { NextRequest, NextResponse } from "next/server";

import { getCachedGallery, PUBLIC_CACHE_HEADERS } from "@/lib/marketing/cache";

export const runtime = "nodejs";

type RouteParams = Promise<{ key: string }>;

/**
 * GET /api/public/galleries/[key] — galería pública cacheada (§6.2).
 * Sin auth y sin rate limit (D6, patrón /api/public/posts). Solo imágenes
 * activas ordenadas; galería existente sin imágenes activas → 200 `images: []`
 * (estado válido — el block decide renderizar null). Key desconocida → 404.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: RouteParams }
) {
  const { key } = await params;
  const gallery = await getCachedGallery(key);

  if (!gallery) {
    return NextResponse.json({ error: "Galería no encontrada" }, { status: 404 });
  }

  return NextResponse.json(
    {
      gallery: {
        key: gallery.key,
        name: gallery.name,
        description: gallery.description,
        images: gallery.images.map((image) => ({ url: image.url, alt: image.alt })),
      },
    },
    { headers: PUBLIC_CACHE_HEADERS }
  );
}
