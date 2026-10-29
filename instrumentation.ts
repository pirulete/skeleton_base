import * as Sentry from "@sentry/nextjs"

export async function register() {
  // Solo nodejs: no existe edge runtime en este proyecto (sin middleware.ts).
  // sentry.client.config.ts NO se importa aquí: el SDK v9 lo auto-inyecta vía
  // webpack y importarlo duplicaría el init en el browser.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config")
  }
}

export const onRequestError = Sentry.captureRequestError
