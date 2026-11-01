import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { generateTemporaryPassword } from "@/lib/auth/password";
import { adminCreateUserSchema, userListQuerySchema } from "@/lib/validations/user";
import { listUsers, createUserByAdmin } from "@/lib/db/queries/users";
import { getUserByEmail } from "@/lib/db/queries/auth";
import { auditUserCreated, extractRequestContext } from "@/lib/audit/helpers";

export const runtime = "nodejs";

/**
 * GET /api/admin/users — listado paginado (guard `users.manage`, Fase M §2.1).
 * Shape `{users, total}`; sin `passwordHash` (select explícito en la query).
 */
export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "users.manage");
    if (guardError) return guardError;

    const { searchParams } = new URL(request.url);
    const query = userListQuerySchema.parse({
      limit: searchParams.get("limit") ?? undefined,
      offset: searchParams.get("offset") ?? undefined,
      search: searchParams.get("search") ?? undefined,
      role: searchParams.get("role") ?? undefined,
      status: searchParams.get("status") ?? undefined,
    });

    const { users, total } = await listUsers(query);
    return NextResponse.json({ users, total }, { status: 200 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Query inválida", details: error.errors },
        { status: 400 }
      );
    }
    console.error("[admin/users] Error en GET:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}

/**
 * POST /api/admin/users — crea usuario (guard `users.manage`, Fase M §2.2/D3).
 * El usuario nace TEMPORARY + emailVerifiedAt seteado (claim mustChange se
 * deriva en el primer login). El password temporal se genera en el servidor,
 * se hashea con bcrypt y el claro se devuelve SOLO en este 201 (nunca se
 * persiste ni se re-emite). Email ocupado → 409 EMAIL_TAKEN.
 */
export async function POST(request: NextRequest) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "users.manage");
    if (guardError) return guardError;

    const body = await request.json();
    const parsed = adminCreateUserSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Datos inválidos", details: parsed.error.errors },
        { status: 400 }
      );
    }

    const existing = await getUserByEmail(parsed.data.email);
    if (existing) {
      return NextResponse.json({ error: "EMAIL_TAKEN" }, { status: 409 });
    }

    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await bcrypt.hash(temporaryPassword, 10);

    const user = await createUserByAdmin({ ...parsed.data, passwordHash });

    await auditUserCreated(
      user.id,
      session!.user.id,
      { email: user.email, role: user.role },
      extractRequestContext(request)
    );

    return NextResponse.json({ user, temporaryPassword }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Datos inválidos", details: error.errors },
        { status: 400 }
      );
    }
    console.error("[admin/users] Error en POST:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
