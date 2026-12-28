import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  getUserByEmail,
  updateUserPassword,
  updateStatus,
  getEmailVerification,
  deleteEmailVerification,
} from "@/lib/db/queries";
import { deleteUserSessions } from "@/lib/db/session-audit-queries";
import bcrypt from "bcryptjs";
import { resetPasswordSchema } from "@/lib/auth/schemas";
import { checkAuthRateLimit } from "@/lib/rate-limit";
import { auditResetPassword, extractRequestContext } from "@/lib/audit/helpers";

// reset-password es el ÚNICO punto que aplica la contraseña y exige el código
// de email_verifications. Validación server-side autoritativa: si el atacante
// hace POST directo sin código válido, no puede tomar el control de la cuenta
// (fix anti-account-takeover Fase 0.1 — el contrato anterior solo pedía
// email + contraseña).

export async function POST(request: NextRequest) {
  try {
    const rl = checkAuthRateLimit(request, 'reset-password');
    if (!rl.allowed) {
      return NextResponse.json({ error: "Demasiadas solicitudes. Intente nuevamente más tarde." }, {
        status: 429,
        headers: { 'Retry-After': String(rl.retryAfter) },
      });
    }

    const body = await request.json();
    const validatedData = resetPasswordSchema.parse(body);

    // 1. Validar el código ANTES de tocar la contraseña. Un email inexistente
    //    no tiene registro → mismo 400 genérico (anti-enumeración: no revela si
    //    el email existe o si el código es inválido).
    const verificationRecord = await getEmailVerification(validatedData.email, validatedData.code);

    if (!verificationRecord) {
      return NextResponse.json({ error: "Código inválido o expirado." }, { status: 400 });
    }

    if (new Date(verificationRecord.expiresAt) < new Date()) {
      await deleteEmailVerification(validatedData.email);
      return NextResponse.json({ error: "El código de verificación ha expirado." }, { status: 400 });
    }

    // 2. Validar que el usuario existe (doble check: el código válido implica
    //    que el email existía al generarlo; protege contra usuarios borrados).
    const user = await getUserByEmail(validatedData.email);
    if (!user) {
      return NextResponse.json({ error: "Código inválido o expirado." }, { status: 400 });
    }

    // 3. Hashear nueva contraseña y actualizar usuario
    const hashedPassword = await bcrypt.hash(validatedData.newPassword, 10);
    await updateUserPassword(validatedData.email, hashedPassword);

    // 4. Consumir el código (uso único) y forzar re-verificación de email
    await deleteEmailVerification(validatedData.email);
    await updateStatus(validatedData.email, 'TEMPORARY');

    // 5. Borrar sesiones activas antiguas por seguridad
    if (user.id) {
      await deleteUserSessions(user.id);
    }

    // 6. Auditoría del reset (endpoint público autenticado por código, sin sesión)
    const { ipAddress } = extractRequestContext(request);
    await auditResetPassword(user.id, user.email, ipAddress);

    return NextResponse.json({
      success: true,
      message: "Contraseña restablecida. Tu cuenta requiere verificación de email (estado TEMPORARY). Inicia sesión.",
      email: validatedData.email,
      status: "TEMPORARY"
    }, { status: 200 });

  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Datos inválidos", details: error.issues }, { status: 400 });
    }
    console.error("[auth] Error al restablecer contraseña:", error);
    return NextResponse.json({ error: "Error al restablecer contraseña" }, { status: 500 });
  }
}
