"use client";

import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ENTITY_TYPES,
  type EntityType,
} from "@/lib/i18n/entity-fields";
import { useAdminFetch } from "@/hooks/use-admin-fetch";

type EntityOption = { id: string; label: string };

const ENTITY_LABELS: Record<EntityType, string> = {
  page: "Páginas",
  section: "Secciones",
  post: "Artículos",
  product: "Productos",
  category: "Categorías",
  settings: "Ajustes",
};

/**
 * Picker del panel: tipo de contenido + entidad. La selección vive en la URL
 * (`?type=&id=`) — el server component es dueño del estado (patrón galerías).
 */
export function EntitySelector({
  entityType,
  entityId,
}: {
  entityType: EntityType;
  entityId?: string;
}) {
  const router = useRouter();
  const { data, loading, error, reload } = useAdminFetch<{ entities: EntityOption[] }>(
    `/api/admin/translations/entities?entityType=${entityType}`,
  );
  const entities = data?.entities ?? [];

  const navigate = (type: EntityType, id?: string) => {
    const params = new URLSearchParams({ type });
    if (id) params.set("id", id);
    router.replace(`/admin/translations?${params.toString()}`);
  };

  return (
    <Card className="flex flex-col gap-4 p-4 sm:flex-row sm:items-end">
      <div className="flex-1 space-y-2">
        <p className="text-sm font-medium">Tipo de contenido</p>
        <Select value={entityType} onValueChange={(value) => navigate(value as EntityType)}>
          <SelectTrigger aria-label="Tipo de contenido" className="w-full sm:w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ENTITY_TYPES.map((type) => (
              <SelectItem key={type} value={type}>
                {ENTITY_LABELS[type]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex-1 space-y-2">
        <p className="text-sm font-medium">Entidad</p>
        {error ? (
          <div className="flex items-center gap-2">
            <p className="text-sm text-destructive">{error}</p>
            <Button variant="outline" size="sm" onClick={reload}>
              Reintentar
            </Button>
          </div>
        ) : (
          <Select
            value={entityId ?? ""}
            onValueChange={(value) => navigate(entityType, value)}
            disabled={loading || entities.length === 0}
          >
            <SelectTrigger aria-label="Entidad" className="w-full sm:w-72">
              <SelectValue
                placeholder={
                  loading ? "Cargando…" : "Selecciona una entidad"
                }
              />
            </SelectTrigger>
            <SelectContent>
              {entities.map((entity) => (
                <SelectItem key={entity.id} value={entity.id}>
                  {entity.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {loading && !data && <RefreshCw className="h-4 w-4 animate-spin" aria-hidden />}
      {!loading && !error && entities.length === 0 && (
        <p className="text-sm text-muted-foreground">Sin entidades de este tipo</p>
      )}
    </Card>
  );
}
