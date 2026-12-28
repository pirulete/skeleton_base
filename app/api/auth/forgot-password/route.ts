import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getUserByEmail, createEmailVerification } from "@/lib/db/queries";
import { sendVerificationEmail } from "@/lib/email/send-verification";
import { forgotPasswordSchema } from "@/lib/auth/schemas";
import { checkAuthRateLimit } from "@/lib/rate-limit";

// Contrato email-only: forgot-password SOLO solicita el código.
// NO acepta contraseñas — la mutación de contraseña vive exclusivamente en
// reset-password (que exige y valida el código). `.strict()` rechaza campos
// extra (p. ej. newPassword) para evitar el account takeover por POST directo
// (fix Fase 0.1: el contrato anterior cambiaba la contraseña con solo el email).

function generateVerificationCode(): string {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

export async function POST(request: NextRequest) {
  try {
    const rl = checkAuthRateLimit(request, 'forgot-password');
    if (!rl.allowed) {
      return NextResponse.json({ error: "Demasiadas solicitudes. Intente nuevamente más tarde." }, {
        status: 429,
        headers: { 'Retry-After': String(rl.retryAfter) },
      });
    }

    const body = await request.json();
    const validatedData = forgotPasswordSchema.parse(body);

    // 1. Validar que el usuario existe (sin revelar la existencia — anti-enumeración)
    const user = await getUserByEmail(validatedData.email);

    if (user) {
      // 2. Generar código y enviar email. NO cambia contraseña ni estado aquí.
      const verificationCode = generateVerificationCode();
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
      await createEmailVerification(validatedData.email, verificationCode, expiresAt);

      await sendVerificationEmail(validatedData.email, verificationCode, user.firstName || undefined);
    }

    // D6 (anti-enumeración): SIEMPRE el mismo 200 genérico, con o sin usuario.
    return NextResponse.json({
      success: true,
      message: "Si el correo existe, se enviaron instrucciones.",
    }, { status: 200 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Datos inválidos", details: error.issues }, { status: 400 });
    }
    console.error("[auth] Error al solicitar restablecimiento de contraseña:", error);
    return NextResponse.json({ error: "Error al solicitar restablecimiento de contraseña" }, { status: 500 });
  }
}
