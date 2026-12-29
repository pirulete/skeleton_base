import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { tenantUpdateSchema } from "@/lib/validations/tenant";
import { isUuid } from "@/lib/validations/user";
import { getTenantById, updateTenant } from "@/lib/db/queries/tenant-queries";
import { auditUpdate, extractRequestContext } from "@/lib/audit/helpers";

export const runtime = "nodejs";

/**
 * PATCH /api/admin/tenants/[id] — actualiza `name` y/o `status`
 * (ACTIVE | SUSPENDED) — guard `platform.tenants.manage` (solo SUPER_ADMIN).
 * 404 id inexistente/malformado (mismo body: sin oráculo de ids) ·
 * 400 sin campos o enum inválido. Auditoría UPDATE con valores viejos/nuevos.
 *
 * Suspender solo cambia el registro: los consumidores (Fase R) deben chequear
 * `status` vía `assertTenantExists`/resolve antes de usar el tenant.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "platform.tenants.manage");
    if (guardError) return guardError;

    const { id } = await params;
    if (!isUuid(id)) {
      return NextResponse.json({ error: "Tenant no encontrado" }, { status: 404 });
    }

    const body = await request.json().catch(() => null);
    const parsed = tenantUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: parsed.error.issues },
        { status: 400 }
      );
    }

    const found = await getTenantById(id);
    if (!found) {
      return NextResponse.json({ error: "Tenant no encontrado" }, { status: 404 });
    }

    const updated = await updateTenant(id, parsed.data);
    if (!updated) {
      return NextResponse.json({ error: "Tenant no encontrado" }, { status: 404 });
    }

    await auditUpdate(
      "tenant",
      id,
      { name: found.name, status: found.status },
      { name: updated.name, status: updated.status },
      {
        userId: session!.user.id,
        metadata: { action: "tenant_updated" },
        ...extractRequestContext(request),
      }
    );

    return NextResponse.json({ tenant: updated }, { status: 200 });
  } catch (error) {
    console.error("[admin/tenants/[id]] Error en PATCH:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
