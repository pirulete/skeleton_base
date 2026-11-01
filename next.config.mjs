import { withSentryConfig } from "@sentry/nextjs"

/** @type {import('next').NextConfig} */
const securityHeaders = [
  {
    key: 'X-Content-Type-Options',
    value: 'nosniff',
  },
  {
    key: 'X-Frame-Options',
    // I (2026-10-31-preview-real): DENY → SAMEORIGIN para el iframe same-origin del
    // preview admin. Cross-origin sigue bloqueado (clickjacking externo intacto).
    // Aprobado explícitamente en feature-spec. CSP no define frame-ancestors (único
    // control es XFO). Evolución: frame-ancestors 'self' por ruta (Fase > I).
    value: 'SAMEORIGIN',
  },
  {
    key: 'X-XSS-Protection',
    value: '1; mode=block',
  },
  {
    key: 'Referrer-Policy',
    value: 'strict-origin-when-cross-origin',
  },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=()',
  },
  {
    key: 'Content-Security-Policy',
    // Fase O (BLOCKING-2): cdn.jsdelivr.net en script-src + style-src para
    // swagger-ui-dist@5 en /api-docs (swagger-ui.min.css + bundle.min.js).
    value: "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.googletagmanager.com https://*.ingest.sentry.io https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net; img-src 'self' data: blob: https://*.vercel-storage.com; font-src 'self' https://fonts.gstatic.com; connect-src 'self' https://*.ingest.sentry.io https://*.google-analytics.com; frame-src 'self' https://*.vercel-storage.com; object-src 'none'; base-uri 'self'",
  },
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=31536000; includeSubDomains',
  },
]

const nextConfig = {
  // BUG-3 fix (Fase I → Next 16): streaming metadata (default) manda el shell
  // con HTTP 200 ANTES de resolver generateMetadata → notFound() del guard de
  // /preview quedaba soft-404. htmlLimitedBots /.*/ lo desactiva: metadata
  // bloquea el render (como para bots HTML) → el guard decide el status ANTES
  // del flush (docs loading.md §Status Codes). Trade-off: TTFB +metadata.
  htmlLimitedBots: /.*/,
  images: {
    formats: ['image/avif', 'image/webp'],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.public.blob.vercel-storage.com',
      },
    ],
  },
  experimental: {
    inlineCss: true,
    optimizePackageImports: [
      'lucide-react',
      '@radix-ui/react-dialog',
      '@radix-ui/react-dropdown-menu',
      '@radix-ui/react-popover',
      '@radix-ui/react-select',
      '@radix-ui/react-tabs',
      '@radix-ui/react-tooltip',
    ],
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: securityHeaders,
      },
    ]
  },
}

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  silent: !process.env.CI,
  hideSourceMaps: true,
  tunnelRoute: "/monitoring-tunnel",
  authToken: process.env.SENTRY_AUTH_TOKEN,
})
