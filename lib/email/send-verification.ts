import { Resend } from 'resend'
import nodemailer from 'nodemailer'

export type EmailTransport = 'smtp' | 'resend' | 'log'

/**
 * Decide el transporte de email según variables de entorno (lógica pura →
 * unit-testeable). Prioridad: SMTP (ej: Gmail free, sin dominio propio) >
 * Resend (requiere dominio verificado) > log (sin configurar).
 *
 * Fix Fase 0.4: antes solo existía Resend y un dominio sin verificar en
 * producción devolvía `success: true` silencioso → registro/verificación
 * colgados sin que nadie supiera por qué.
 */
export function resolveEmailTransport(
  env: Record<string, string | undefined> = process.env
): EmailTransport {
  if (env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS) return 'smtp'
  if (env.RESEND_API_KEY) return 'resend'
  return 'log'
}

function verificationHtml(code: string, firstName?: string): string {
  return `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
          <div style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 30px; border-radius: 8px 8px 0 0; text-align: center;">
            <h1 style="margin: 0; font-size: 28px; font-weight: bold;">Verificación de Email</h1>
          </div>

          <div style="background: #f9fafb; padding: 30px; border-radius: 0 0 8px 8px;">
            <p style="font-size: 16px; color: #111827; margin: 0 0 20px 0;">
              Hola${firstName ? ' ' + firstName : ''},
            </p>

            <p style="font-size: 14px; color: #6b7280; margin: 0 0 30px 0; line-height: 1.6;">
              Para completar tu registro, verifica tu correo electrónico usando el código de 6 dígitos a continuación.
            </p>

            <div style="background: white; border: 2px solid #667eea; border-radius: 8px; padding: 30px; text-align: center; margin: 30px 0;">
              <p style="font-size: 12px; color: #9ca3af; margin: 0 0 15px 0; text-transform: uppercase; letter-spacing: 2px;">
                Código de Verificación
              </p>
              <p style="font-size: 42px; font-weight: bold; color: #667eea; margin: 0; letter-spacing: 8px; font-family: 'Courier New', monospace;">
                ${code}
              </p>
            </div>

            <p style="font-size: 13px; color: #6b7280; margin: 0 0 20px 0; line-height: 1.6;">
              Este código expira en <strong>24 horas</strong>. Si no reconoces este registro, por favor ignora este correo.
            </p>
          </div>
        </div>
      `
}

/**
 * Envía email de verificación con código.
 *
 * Transporte (resolveEmailTransport):
 * - smtp    → nodemailer (ej: Gmail free con App Password, sin dominio propio)
 * - resend  → Resend (requiere dominio verificado)
 * - log     → sin configurar en producción: fallo HONESTO
 *
 * En desarrollo/testing NUNCA envía (loguea el código, ya guardado en BD).
 * En producción los fallos se reportan con `success: false` (fix Fase 0.4:
 * un dominio sin verificar en Resend devolvía success:true y dejaba el
 * registro colgado sin código).
 */
export async function sendVerificationEmail(
  email: string,
  code: string,
  firstName?: string
): Promise<{ success: boolean; error?: string }> {
  try {
    console.log(
      `\n[auth] ========================================\n` +
      `[auth] ENVIANDO CÓDIGO DE VERIFICACIÓN\n` +
      `[auth] Email: ${email}\n` +
      `[auth] Código: ${code}\n` +
      `[auth] ========================================\n`
    )

    // Desarrollo/test: nunca envía; el código queda en BD + consola.
    if (process.env.NODE_ENV !== 'production') {
      console.warn(
        `[auth] [MODO DESARROLLO] El código ${code} fue guardado en BD pero NO se envió por email. ` +
        `Usa este código para testing.\n`
      )
      return { success: true }
    }

    const subject = 'Verifica tu correo'
    const html = verificationHtml(code, firstName)
    const transport = resolveEmailTransport()

    if (transport === 'smtp') {
      const port = Number(process.env.SMTP_PORT ?? 587)
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure: port === 465,
        auth: {
          user: process.env.SMTP_USER as string,
          pass: process.env.SMTP_PASS as string,
        },
      })
      const info = await transporter.sendMail({
        from: process.env.EMAIL_FROM || process.env.SMTP_USER,
        to: email,
        subject,
        html,
      })
      console.log(`[auth] ✓ Email enviado (SMTP). messageId: ${info.messageId}\n`)
      return { success: true }
    }

    if (transport === 'resend') {
      // Inicialización perezosa: new Resend(undefined) lanza al importar el
      // módulo; solo se crea el cliente cuando realmente se va a usar.
      const resend = new Resend(process.env.RESEND_API_KEY)
      const result = await resend.emails.send({
        from: process.env.RESEND_FROM_EMAIL || 'noreply@resend.dev',
        to: email,
        subject,
        html,
      })

      if (result.error) {
        // Producción: fallo HONESTO (antes success:true silenciaba dominios sin
        // verificar y el registro quedaba sin código).
        console.error(
          '[auth] ✗ Error enviando con Resend:',
          result.error.message,
          result.error.name
        )
        return { success: false, error: 'Error al enviar email de verificación' }
      }

      console.log(`[auth] ✓ Email enviado (Resend). id: ${result.data?.id}\n`)
      return { success: true }
    }

    // Sin transporte configurado (ni SMTP ni Resend) en producción.
    console.error(
      `[auth] ✗ Sin transporte de email configurado (falta SMTP_HOST/USER/PASS o RESEND_API_KEY). Código: ${code}`
    )
    return { success: false, error: 'Servicio de email no configurado' }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error)
    console.error('[auth] Error in sendVerificationEmail:', errorMessage)
    return { success: false, error: 'Error al enviar email de verificación' }
  }
}
