import * as Sentry from "@sentry/nextjs"

// Client config auto-inyectado por el SDK v9 vía webpack (NO importar desde
// instrumentation.ts — duplicaría el init en el browser).
Sentry.init({
  dsn: process.env.SENTRY_DSN,
  environment: process.env.VERCEL_ENV || process.env.NODE_ENV || "development",
  tracesSampleRate: 0,
  enabled: process.env.VERCEL_ENV === "production",
  beforeSend: (event) =>
    event.request?.url?.includes("/api/health") ? null : event,
})
