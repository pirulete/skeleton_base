import * as Sentry from "@sentry/nextjs"
import { NextResponse } from "next/server"
import { safeLogText } from "@/lib/pii/mask"

/**
 * Wrapper de errores de TODOS los route handlers.
 *
 * Si el error trae un `status` HTTP válido (400–599) se respeta — p. ej.
 * `TenantNotFoundError` de lib/db/tenant.ts → 404 en vez de 500 genérico
 * (fix Fase 0.3). Cualquier otro error sigue saliendo como 500 sin filtrar
 * mensajes internos.
 */
export async function apiHandler<T>(
  handler: () => Promise<NextResponse<T>>,
  tag: string
): Promise<NextResponse> {
  try {
    return await handler()
  } catch (error) {
    Sentry.captureException(error)
    // Fase 4 (Ley 21.719): los mensajes/stacks de error con frecuencia
    // embeben emails, RUT o tarjetas → se enmascaran ANTES de salir al log.
    // Sentry conserva el error crudo (su propio scrubbing aplica allí).
    const raw = error instanceof Error ? error.stack || error.message : String(error)
    console.error(`[${tag}]`, safeLogText(raw)) // nosemgrep: unsafe-formatstring — console.error no usa printf
    const status = (error as { status?: unknown }).status
    if (typeof status === "number" && status >= 400 && status < 600) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : "Error interno del servidor" },
        { status }
      )
    }
    return NextResponse.json(
      { error: "Error interno del servidor" },
      { status: 500 }
    )
  }
}
