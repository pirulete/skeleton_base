import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import {
  detailQuerySchema,
  rowQuerySchema,
  upsertBodySchema,
} from "@/lib/validations/translations";
import {
  canTranslateField,
  capabilityForEntity,
  isEntityType,
} from "@/lib/i18n/entity-fields";
import { getSourceFields } from "@/lib/i18n/source-resolver";
import {
  deleteTranslation,
  listTranslationsForEntity,
  upsertTranslations,
} from "@/lib/db/queries/translations";
import { tagsForTranslation } from "@/lib/i18n/invalidation";
import { revalidateMarketing } from "@/lib/marketing/cache";
import { auditDelete, auditUpdate, extractRequestContext } from "@/lib/audit/helpers";

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Guard dinámico ANTES de parse/DB (§2.2): la capability depende del
 * entityType crudo. Inválido → default `marketing.content` (luego Zod → 400);
 * `settings` → `marketing.settings` (EDITOR no puede esquivar nav/siteName).
 */
async function guardFor(rawType: unknown) {
  const session = await auth();
  const capability = isEntityType(rawType) ? capabilityForEntity(rawType) : "marketing.content";
  const guardError = guardAdmin(session, capability);
  return { session, guardError };
}

function zodResponse(error: z.ZodError) {
  return NextResponse.json(
    { error: "Datos inválidos", details: error.issues },
    { status: 400 },
  );
}

/**
 * GET /api/admin/translations — detalle source ES + traducciones (lectura).
 * `?entityType&entityId&locale?` (default locale=en). Entidad inexistente o
 * no traducible → 404.
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const { guardError } = await guardFor(searchParams.get("entityType"));
    if (guardError) return guardError;

    const query = detailQuerySchema.parse({
      entityType: searchParams.get("entityType") ?? undefined,
      entityId: searchParams.get("entityId") ?? undefined,
      locale: searchParams.get("locale") ?? undefined,
    });

    const source = await getSourceFields(query.entityType, query.entityId);
    if (!source) {
      return NextResponse.json({ error: "Entidad no encontrada" }, { status: 404 });
    }

    const translations = await listTranslationsForEntity(
      query.entityType,
      query.entityId,
      query.locale,
    );
    return NextResponse.json({ source, translations }, { status: 200, headers: NO_STORE });
  } catch (error) {
    if (error instanceof z.ZodError) return zodResponse(error);
    console.error("[admin/translations] Error en GET:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}

/**
 * PUT /api/admin/translations — upsert bulk (1..100 filas de UNA entidad).
 * 400: schema inválido · field fuera de registry · entidad inexistente.
 * 1 evento de auditoría por bulk + revalidación SOLO de tags del locale (AC5).
 */
export async function PUT(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const rawType = (body as { entityType?: unknown } | null)?.entityType;
    const { session, guardError } = await guardFor(rawType);
    if (guardError) return guardError;

    const parsed = upsertBodySchema.safeParse(body);
    if (!parsed.success) return zodResponse(parsed.error);
    const { entityType, entityId, locale, rows } = parsed.data;

    if (!rows.every((row) => canTranslateField(entityType, row.field))) {
      return NextResponse.json({ error: "Campo no traducible" }, { status: 400 });
    }

    // Entidad inexistente → 400 (nunca crea filas fantasma).
    const source = await getSourceFields(entityType, entityId);
    if (!source) {
      return NextResponse.json({ error: "Entidad no encontrada" }, { status: 400 });
    }

    // Filas repetidas del mismo campo → ON CONFLICT afectaría 2 veces la misma
    // clave en un solo INSERT: se deduplica conservando la última aparición.
    const deduped = [...new Map(rows.map((row) => [row.field, row])).values()];

    const existing = await listTranslationsForEntity(entityType, entityId, locale);
    const previous = new Map(existing.map((row) => [row.field, row.value]));
    const oldValues: Record<string, unknown> = {};
    const newValues: Record<string, unknown> = {};
    for (const row of deduped) {
      oldValues[row.field] = previous.has(row.field) ? previous.get(row.field) : null;
      newValues[row.field] = row.value;
    }

    const saved = await upsertTranslations(
      deduped.map((row) => ({
        entityType,
        entityId,
        field: row.field,
        locale,
        value: row.value,
      })),
    );

    await auditUpdate(
      "content_translations",
      `${entityType}:${entityId}`,
      oldValues,
      newValues,
      {
        userId: session!.user.id,
        ...extractRequestContext(request),
        metadata: { locale, fields: deduped.map((row) => row.field) },
      },
    );

    revalidateMarketing(await tagsForTranslation(entityType, entityId, locale));

    return NextResponse.json({ ok: true, saved: saved.length }, { status: 200 });
  } catch (error) {
    if (error instanceof z.ZodError) return zodResponse(error);
    console.error("[admin/translations] Error en PUT:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}

/**
 * DELETE /api/admin/translations — borra una traducción (revertir a ES).
 * `?entityType&entityId&field&locale` · 400 field no registrado · 404 fila ausente.
 */
export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const { session, guardError } = await guardFor(searchParams.get("entityType"));
    if (guardError) return guardError;

    const query = rowQuerySchema.parse({
      entityType: searchParams.get("entityType") ?? undefined,
      entityId: searchParams.get("entityId") ?? undefined,
      field: searchParams.get("field") ?? undefined,
      locale: searchParams.get("locale") ?? undefined,
    });
    const { entityType, entityId, field, locale } = query;

    if (!canTranslateField(entityType, field)) {
      return NextResponse.json({ error: "Campo no traducible" }, { status: 400 });
    }

    const existing = await listTranslationsForEntity(entityType, entityId, locale);
    const target = existing.find((row) => row.field === field);
    if (!target) {
      return NextResponse.json({ error: "Traducción no encontrada" }, { status: 404 });
    }

    await deleteTranslation(entityType, entityId, field, locale);

    await auditDelete(
      "content_translations",
      `${entityType}:${entityId}`,
      { [field]: target.value },
      {
        userId: session!.user.id,
        ...extractRequestContext(request),
        metadata: { locale, fields: [field] },
      },
    );

    revalidateMarketing(await tagsForTranslation(entityType, entityId, locale));

    return NextResponse.json({ ok: true }, { status: 200 });
  } catch (error) {
    if (error instanceof z.ZodError) return zodResponse(error);
    console.error("[admin/translations] Error en DELETE:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
