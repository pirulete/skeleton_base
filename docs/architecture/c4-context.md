# C4 Level 1 — System Context

> Diagrama de contexto del sistema `skeleton_base` (whitelabel Next.js 16).
> Nivel 1 de la notación C4 de Simon Brown: actores, sistema y sistemas externos.
>
> **Formato:** Mermaid `flowchart` con semántica C4 — GitHub no soporta la sintaxis
> C4 estricta (`C4Context`/`C4Container`), por lo que los límites se modelan como
> subgrafos, los actores como nodos redondeados, las bases de datos como cilindros
> y los sistemas externos con borde punteado.

## Diagrama

```mermaid
flowchart TB
    %% ── Actores ──────────────────────────────────────────────
    visitor["Visitante<br/>anon · sin sesión"]
    user["Usuario<br/>TEMPORARY · ACTIVE · LOCKED"]
    admin["Editor / Admin<br/>back-office · rol USER/EDITOR/ADMIN/SUPER_ADMIN"]

    %% ── Sistema ─────────────────────────────────────────────
    subgraph sys_boundary["skeleton_base"]
        direction TB
        sys["Sistema whitelabel<br/>Next.js 16 App Router + TypeScript"]
    end

    %% ── Sistemas externos ───────────────────────────────────
    neon[("NeonDB<br/>PostgreSQL serverless")]
    blob[("Vercel Blob<br/>storage de media")]
    resend["Resend<br/>emails de verificación"]
    push["Servicio Web Push<br/>VAPID"]
    gtm["Google Tag Manager<br/>analytics opt-in"]
    gh["GitHub Actions<br/>CI · smoke post-deploy"]

    %% ── Relaciones ──────────────────────────────────────────
    visitor -->|"navega · se registra"| sys
    user -->|"usa el área privada"| sys
    admin -->|"opera el back-office"| sys

    sys -->|"lectura/escritura · Drizzle ORM"| neon
    sys -->|"upload / delete de archivos"| blob
    sys -->|"envío de emails"| resend
    sys -->|"envío de notificaciones"| push
    sys -->|"pageviews (solo si consentimiento aceptado)"| gtm
    gh -->|"deploy + gates"| sys
```

## Elementos del diagrama

| Tipo | Elemento | Descripción |
|------|----------|-------------|
| Actor | Visitante | Sin sesión; consume el sitio público (`/`, `/blog`, `/shop`, `/[slug]`) |
| Actor | Usuario | Sesión Auth.js; estados `TEMPORARY` → `ACTIVE` → `LOCKED`. Área privada `app/(app)` |
| Actor | Editor / Admin | Roles con `admin.access`; back-office `app/admin` |
| Sistema | skeleton_base | Monolito Next.js 16 — única frontera desplegable |
| Externo | NeonDB | Datos de negocio, perfil, sesiones, auditoría, CMS, rúbricas |
| Externo | Vercel Blob | Media library y galerías (`BLOB_READ_WRITE_TOKEN`) |
| Externo | Resend | Verificación de email y transaccionales |
| Externo | Web Push | Suscripciones VAPID + envío (`lib/push/sender.ts`) |
| Externo | Google Tag Manager | Renderizado solo si `cookie_consent = accepted` |
| Externo | GitHub Actions | `ci.yml`, `post-deploy.yml`, `db-backup.yml` |

## Notas de alcance

- **No se muestra** el scaffold multi-tenancy de la Fase P: `lib/db/tenant.ts` está
  dormido (ningún route handler lo consume), por lo que no es un contenedor activo
  del contexto actual. Ver `c4-container.md` para su ubicación potencial.
- `session_config` (TTL sliding) y `audit_logs` viven en NeonDB y no se dibujan
  como actores externos separados.
- GTM es condicional: sin aceptar cookies, el componente emite **0 tags**.
