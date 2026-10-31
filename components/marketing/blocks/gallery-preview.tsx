"use client";

import type { z } from "zod";

import { Section, SectionHeader } from "@/components/ui/section";
import { Images } from "lucide-react";
import type { gallerySchema } from "@/lib/marketing/schemas";

type GalleryBlockConfig = z.infer<typeof gallerySchema>;

/**
 * Preview admin del block gallery (client, sin DB): placeholder con la key
 * seleccionada. El render real vive en `blocks/gallery.tsx` (server).
 */
export function GalleryPreview({
  config,
  className,
}: {
  config: GalleryBlockConfig;
  className?: string;
}) {
  return (
    <Section className={className}>
      <SectionHeader
        title={config.title || "Galería"}
        subtitle={config.subtitle}
        centered
      />
      <div className="flex aspect-[16/9] w-full flex-col items-center justify-center gap-3 rounded-xl border border-border bg-muted text-muted-foreground">
        <Images className="h-10 w-10 opacity-40" aria-hidden />
        <p className="text-sm">
          {config.galleryKey ? (
            <>
              Galería <span className="font-mono">{config.galleryKey}</span> · carrusel público
            </>
          ) : (
            "Selecciona una galería en la configuración"
          )}
        </p>
      </div>
    </Section>
  );
}
