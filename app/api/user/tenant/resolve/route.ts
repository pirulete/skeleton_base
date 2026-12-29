import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { guardUser } from "@/lib/auth/admin-guard";
import { tenantResolveSchema } from "@/lib/validations/tenant";
import { findTenantBySlug } from "@/lib/db/queries/tenant-queries";
import {
  createTenantCookieValue,
  tenantCookieOptions,
  TENANT_COOKIE,
} from "@/lib/tenant/cookie";

export const runtime = "nodejs";

/**
 * POST /api/user/tenant/resolve — selecciona el tenant de la sesión (Fase Q).
 * Guard `guardUser` (TEMPORARY/ACTIVE, nunca LOCKED).
 *
 * Valida `slug` contra `public.tenants`: solo un tenant existente con
 * `status='ACTIVE'` emite la cookie firmada `tenant_slug` (httpOnly, 30d).
 * **Anti-oráculo**: inexistente y SUSPENDED responden el MISMO 404 genérico —
 * no hay forma de enumerar qué slugs están registrados.
 *
 * Vivimos en un route handler porque los RSC no pueden emitir `Set-Cookie`.
 */
export async function POST(request: NextRequest) {
  try {
    const session = await auth();
    const guardError = guardUser(session);
    if (guardError) return guardError;

    const body = await request.json().catch(() => null);
    const parsed = tenantResolveSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: parsed.error.issues },
        { status: 400 }
      );
    }

    const tenant = await findTenantBySlug(parsed.data.slug);
    if (!tenant || tenant.status !== "ACTIVE") {
      return NextResponse.json({ error: "Tenant no disponible" }, { status: 404 });
    }

    const response = NextResponse.json({ tenantSlug: tenant.slug }, { status: 200 });
    response.cookies.set(
      TENANT_COOKIE,
      createTenantCookieValue(tenant.slug),
      tenantCookieOptions()
    );
    return response;
  } catch (error) {
    console.error("[user/tenant/resolve] Error en POST:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}

/**
 * DELETE /api/user/tenant/resolve — limpia la cookie `tenant_slug` (idempotente).
 * Sin cookie válida, `resolveTenantSlug` vuelve a la precedencia normal
 * (header gated → subdominio → env → null = single-tenant, D3).
 */
export async function DELETE() {
  try {
    const session = await auth();
    const guardError = guardUser(session);
    if (guardError) return guardError;

    const response = NextResponse.json({ ok: true }, { status: 200 });
    response.cookies.set(TENANT_COOKIE, "", { ...tenantCookieOptions(), maxAge: 0 });
    return response;
  } catch (error) {
    console.error("[user/tenant/resolve] Error en DELETE:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
