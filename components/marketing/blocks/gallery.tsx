import type { z } from "zod";

import { Section, SectionHeader } from "@/components/ui/section";
import { getCachedGallery } from "@/lib/marketing/cache";
import type { gallerySchema } from "@/lib/marketing/schemas";
import { GalleryCarousel } from "./gallery-carousel";

type GalleryBlockConfig = z.infer<typeof gallerySchema>;

/**
 * Block gallery (server, domain block vía `DOMAIN_BLOCKS`): lee la galería por
 * key con caché tags (`galleries:{key}` + `galleries:all`) y renderiza el
 * carrusel. Tolerancia pública: key inexistente o sin imágenes activas → null.
 */
export async function GalleryBlock({
  config,
  className,
}: {
  config: GalleryBlockConfig;
  className?: string;
}) {
  const gallery = await getCachedGallery(config.galleryKey);
  if (!gallery || gallery.images.length === 0) return null;

  return (
    <Section className={className}>
      {(config.title || config.subtitle) && (
        <SectionHeader
          title={config.title || gallery.name}
          subtitle={config.subtitle}
          centered
        />
      )}
      <GalleryCarousel
        images={gallery.images.map((image) => ({ url: image.url, alt: image.alt }))}
        name={gallery.name}
      />
    </Section>
  );
}
