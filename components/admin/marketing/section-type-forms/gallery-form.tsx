"use client";

import type { BlockFormProps } from "./types";
import { Field } from "./fields";
import { useAdminFetch } from "@/hooks/use-admin-fetch";

type GalleryOption = { id: string; key: string; name: string; imageCount: number };

/** Dropdown de galerías (GET /api/admin/galleries) + título/subtítulo. */
export function GalleryForm({ config, onChange }: BlockFormProps) {
  const { data } = useAdminFetch<{ galleries: GalleryOption[] }>("/api/admin/galleries");
  const galleries = data?.galleries ?? [];
  const current = galleries.find((g) => g.key === config.galleryKey);

  return (
    <div className="space-y-4">
      <Field
        spec={{
          key: "galleryKey",
          label: "Galería",
          type: "select",
          placeholder: galleries.length ? "Seleccionar galería" : "Sin galerías creadas",
          options: galleries.map((g) => ({
            value: g.key,
            label: `${g.name} (${g.imageCount} imágenes)`,
          })),
        }}
        value={config.galleryKey}
        onChange={(v) => onChange({ ...config, galleryKey: v })}
      />
      {Boolean(config.galleryKey) && !current && (
        <p className="text-xs text-muted-foreground">
          Esta key no existe todavía (la galería fue eliminada).
        </p>
      )}
      <Field
        spec={{ key: "title", label: "Título", type: "text", placeholder: "Galería" }}
        value={config.title}
        onChange={(v) => onChange({ ...config, title: v })}
      />
      <Field
        spec={{ key: "subtitle", label: "Subtítulo", type: "textarea" }}
        value={config.subtitle}
        onChange={(v) => onChange({ ...config, subtitle: v })}
      />
    </div>
  );
}
