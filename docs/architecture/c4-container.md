# C4 Level 2 — Container Diagram

> Contenedores internos de `skeleton_base`: páginas, API, servicios y almacenamiento.
> Nivel 2 de la notación C4 de Simon Brown. Complementa a [`c4-context.md`](./c4-context.md).
>
> **Formato:** Mermaid `flowchart` con semántica C4 (ver nota en el documento de contexto).

## Diagrama

```mermaid
flowchart TB
    browser["Navegador<br/>cliente · service worker /sw.js"]

    subgraph sys_boundary["skeleton_base — Next.js 16 (monolito)"]
        direction TB

        subgraph pages["Páginas (Server Components)"]
            direction TB
            pub["app/(public)<br/>landing · blog · shop · /[slug]<br/>login · register · verify-email · reset · change-password<br/>terminos-y-condiciones · /preview/[id]"]
            priv["app/(app)<br/>/dashboard · /notifications"]
            adm["app/admin<br/>users · audit · sessions · terms · media · contacts<br/>galleries · marketing · translations · rubrics · evaluations"]
        end

        subgraph api["Route Handlers — app/api"]
            direction TB
            api_auth["/api/auth/*<br/>signin · register · verify · reset · logout"]
            api_user["/api/user/*<br/>profile · change-password · notifications · push · terms"]
            api_admin["/api/admin/*<br/>users · audit · sessions · marketing · media · contacts<br/>galleries · rubrics · evaluations · translations"]
            api_public["/api/public/*<br/>contact · settings · galleries · terms"]
            api_meta["/api/health · /api/docs"]
        end

        authjs["Auth.js v5<br/>JWT + sliding session"]
        guards["lib/auth/<br/>guards · role-utils · post-login · step-up"]
        audit["lib/audit/<br/>evaluación en audit_logs"]
        cache["lib/marketing/cache<br/>unstable_cache + revalidateTag"]
        engine["lib/notifications/engine<br/>inbox-first + dedup + dispatch"]
        push_lib["lib/push/<br/>sender VAPID · preferencias"]
        rubric_lib["lib/rubric/<br/>score · radar · evolution · pdf"]
        i18n["lib/i18n<br/>es/en · proxy locale · traducciones"]
        db_layer["lib/db<br/>Drizzle ORM · queries/*"]
        ratelimit["lib/rate-limit<br/>por IP"]
    end

    subgraph storage["Almacenamiento y servicios externos"]
        direction TB
        neon[("NeonDB<br/>users · sessions · audit_logs · marketing_*<br/>notifications · push_* · rubrics · galleries · tenants")]
        blob[("Vercel Blob<br/>media · galleries")]
        resend["Resend"]
        push_svc["Servicio Web Push"]
        gtm["Google Tag Manager"]
    end

    %% ── Flujo navegador ─────────────────────────────────────
    browser -->|"HTTP · cookies httpOnly"| pages
    browser -->|"fetch JSON"| api
    browser -.->|"registra suscripción"| push_lib

    %% ── Páginas → API ───────────────────────────────────────
    pub --> api_public
    pub --> api_auth
    priv --> api_user
    adm --> api_admin

    %% ── API → servicios ─────────────────────────────────────
    api_auth -->|"validateUser / validateAdmin"| guards
    api_admin --> guards
    api_admin --> audit
    api_user --> engine
    api_user --> push_lib
    api_public -->|"rate limit + persistencia"| ratelimit

    guards --> authjs
    authjs -->|"lee sessions · sliding TTL"| neon
    audit -->|"INSERT"| neon
    db_layer -->|"Drizzle"| neon
    engine -->|"persiste inbox"| neon
    engine -->|"dispatch push"| push_lib
    push_lib -->|"web-push + VAPID"| push_svc
    rubric_lib -->|"PDF"| api_admin
    cache -->|"invalida tras mutación"| neon

    %% ── Externos ────────────────────────────────────────────
    api_admin -->|"upload / delete"| blob
    pub -->|"gtmId + consentimiento"| gtm
    api_auth -->|"emails de verificación"| resend
    i18n --> cache
```

## Contenedores

### Interfaz de usuario
| Contenedor | Ruta | Responsabilidad |
|---|---|---|
| Páginas públicas | `app/(public)` | Landing, blog, shop, `/[slug]` dinámicas, funnel de auth, preview de CMS |
| Área privada | `app/(app)` | Dashboard y bandeja de notificaciones (solo `ACTIVE`) |
| Back-office | `app/admin` | Gestión de usuarios, auditoría, sesiones, términos, media, contactos, galerías, CMS, traducciones, rúbricas y evaluaciones |

### API (RMM nivel 2 — recursos + verbos + errores estructurados)
| Contenedor | Prefijo | Guard típico |
|---|---|---|
| Auth | `/api/auth/*` | Público con rate limit |
| Usuario | `/api/user/*` | `validateUser` + `guardUser` |
| Admin | `/api/admin/*` | `guardAdmin(session, capability)` + audit obligatorio |
| Público | `/api/public/*` | Rate limit por IP + `Cache-Control` |
| Meta | `/api/health`, `/api/docs` | Ninguno (health) / estático (swagger) |

### Servicios internos (`lib/`)
| Contenedor | Rol |
|---|---|
| `lib/auth` | Guards, matriz rol→capacidad (`hasCapability`), `postLoginPath`, step-up |
| `lib/audit` | Evaluación de `audit_logs` en toda mutación sensible |
| `lib/marketing/cache` | `unstable_cache` con tags + `revalidateTag` (incluye tags duales por locale) |
| `lib/notifications/engine` | Inbox-first, dedup por `groupId`, dispatch a canales |
| `lib/push` | Web Push con VAPID, revocación en 404/410 |
| `lib/rubric` | Motor puro: score, radar, tendencia, PDF (`@react-pdf/renderer`) |
| `lib/i18n` | Locale por URL (`proxy.ts`), dictionaries es/en, `content_translations` |
| `lib/db` | Drizzle ORM + queries puras (sin caché) |
| `lib/rate-limit` | Rate limiting por IP para endpoints públicos |

### Externos
| Contenedor | Almacén / servicio |
|---|---|
| NeonDB | `users`, `sessions`, `audit_logs`, `marketing_*`, `notifications`, `push_*`, `rubrics`, `galleries`, `tenants` |
| Vercel Blob | Media library (`media/{YYYY}/{MM}/…`) y galerías |
| Resend | Emails de verificación y transaccionales |
| Servicio Web Push | Entrega a `push_subscriptions` registradas |
| Google Tag Manager | Condicionado a consentimiento de cookies |

## Notas de alcance

- **Multi-tenancy (Fase P):** el mecanismo `lib/db/tenant.ts` (`withTenant`/`withPublic`
  con `SET LOCAL search_path`) y la tabla `tenants` existen pero están **dormidos** —
  ningún route handler invoca `resolveTenantSlug`. No se dibuja como camino activo.
- **Caché de sesión:** la sesión real es la fila en `sessions` (gate) sobre un JWT
  de 30 días con sliding window configurable en `session_config`.
- **Preview admin:** `/preview/[id]` es una page route RSC con guard propio
  (404 → exists → `ACTIVE` + `admin.access`), dentro de `app/(public)`.
- Los 11 block types del CMS se renderizan vía `components/marketing/` desde
  `app/(public)`; no es un contenedor separado.
