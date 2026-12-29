# Arquitectura y Convenciones Técnicas

## Descripción General

Proyecto whitelabel con Next.js 16 App Router. Arquitectura de datos híbrida: Auth.js maneja autenticación y sesiones (JWT + sliding session), mientras los datos de perfil y negocio viven en NeonDB usando Drizzle ORM.

## Diagramas de Arquitectura (C4)

Documentación visual en notación C4 de Simon Brown, en `docs/architecture/`:

| Nivel | Documento | Alcance |
|-------|-----------|---------|
| **L1 — Contexto** | [`docs/architecture/c4-context.md`](docs/architecture/c4-context.md) | Actores, el sistema como caja negra y sistemas externos (NeonDB, Blob, Resend, Web Push, GTM, CI) |
| **L2 — Contenedores** | [`docs/architecture/c4-container.md`](docs/architecture/c4-container.md) | Páginas (`(public)` / `(app)` / `admin`), route handlers, servicios de `lib/` y almacenes |

Formato: Mermaid `flowchart` con semántica C4 (GitHub no renderiza la sintaxis C4 estricta `C4Context`/`C4Container`). Si cambia la estructura de carpetas, los guards o el modelo de datos, actualizar ambos diagramas.

## Tecnologías Utilizadas

- **Next.js 16**: Framework React con App Router
- **TypeScript 5.8**: Tipado estricto
- **Auth.js (NextAuth v5)**: Autenticación con credenciales (JWT strategy)
- **NeonDB**: Base de datos PostgreSQL serverless
- **Drizzle ORM**: ORM tipado para consultas
- **Resend**: Envío de emails (verificación)
- **Tailwind CSS v4**: Estilos utilitarios con CSS variables
- **shadcn/ui + Radix UI**: Componentes accesibles
- **Zod**: Validación de schemas
- **Sentry**: Error tracking (opcional)

## Estados de Usuario

| Estado | Significado |
|--------|-------------|
| `TEMPORARY` | Registrado pero email no verificado |
| `ACTIVE` | Email verificado, puede operar |
| `LOCKED` | Bloqueado por intentos fallidos o admin |

Principio: **NUNCA permitir LOCKED** en rutas privadas. TEMPORARY solo si explícitamente declarado.

## Roles

| Rol | Alcance |
|-----|---------|
| `USER` | Área privada (`app/(app)`) |
| `EDITOR` | Back-office: contenido de marketing (`marketing.content`) + acceso al panel |
| `ADMIN` | Back-office completo excepto `users.manage` / `audit.view` + área privada |
| `SUPER_ADMIN` | Todas las capacidades (incluye gestión de usuarios y auditoría) |

### Matriz de capacidades (`lib/auth/role-utils.ts` — fuente única de verdad)

| Capability | SUPER_ADMIN | ADMIN | EDITOR | USER |
|---|---|---|---|---|
| `admin.access` | ✅ | ✅ | ✅ | ❌ |
| `marketing.content` | ✅ | ✅ | ✅ | ❌ |
| `marketing.settings` | ✅ | ✅ | ❌ | ❌ |
| `notifications.manage` | ✅ | ✅ | ❌ | ❌ |
| `media.manage` (declarada) | ✅ | ✅ | ❌ | ❌ |
| `contacts.view` (declarada) | ✅ | ✅ | ❌ | ❌ |
| `galleries.manage` (Fase H) | ✅ | ✅ | ❌ | ❌ |
| `rubrics.manage` (Fase R) | ✅ | ✅ | ❌ | ❌ |
| `users.manage` (Fase C) | ✅ | ❌ | ❌ | ❌ |
| `audit.view` (Fase C) | ✅ | ❌ | ❌ | ❌ |
| `platform.tenants.manage` (Fase Q) | ✅ | ❌ | ❌ | ❌ |

Principio: **nunca comparar `role === '...'` directamente** en handlers/componentes — usar `hasCapability(role, capability)` / `isAdminRole(role)` / `canAssignRole(actor, target)` de `lib/auth/role-utils.ts`, o los guards parametrizados `guardAdmin(session, capability?)` / `validateAdmin(capability?)` (default `admin.access`). Reglas de gobierno (helpers puros, endpoint en Fase C): `wouldSelfDemote` y `wouldDemoteLastSuperAdmin` (con `countSuperAdmins()` de `lib/db/queries/users.ts`).

## Estructura de Carpetas

- `app/(public)` — páginas públicas (landing, login, register, blog, shop, `/[slug]` dinámicas)
  - `app/preview/[id]/` — preview real de páginas del CMS para admins (page route RSC: guard 404 sin redirect `UUID → exists → ACTIVE+admin.access → validateAdmin()`, `noindex`, `force-dynamic`; drafts visibles solo con sesión admin). **Vive FUERA de `(public)`** (fix 2026-12-28): el boundary `loading.tsx` del grupo convertía el `notFound()` del guard en soft-404 (200) — A/B verificado; el chrome público lo reutiliza vía `components/layout/public-shell.tsx`
- `app/(app)` — área privada autenticada (dashboard, settings, notifications)
- `app/admin` — back-office (requiere `validateAdmin`)
  - `app/admin/marketing/` — CMS de marketing (pages, blog, products, categories, settings)
  - `app/admin/media/` — media library (`page.tsx` con guard `media.manage` + estado degradado)
  - `app/admin/contacts/` — bandeja de contactos (`page.tsx` con guard `contacts.view` + banner degradado si falta la tabla)
  - `app/admin/galleries/` — galerías del CMS (`page.tsx` con guard `galleries.manage` + panel `?g={id}`)
  - `app/admin/users/` — gestión de usuarios (`page.tsx` con guard `users.manage`, solo SUPER_ADMIN)
  - `app/admin/audit/` — visor de auditoría (`page.tsx` con guard `audit.view`, solo SUPER_ADMIN, solo lectura)
  - `app/admin/reports/` — reportes del back-office (`page.tsx` con guard `audit.view`: actividad30 días, categorías, top acciones, usuarios por estado — recharts vía `components/admin/reports/report-bar-chart.tsx`, agregación en `lib/admin/report-metrics.ts`)
  - `app/admin/tenants/` — gestión de tenants (`page.tsx` con guard `platform.tenants.manage`, solo SUPER_ADMIN; banner degradado si falta la tabla 0010)
- `app/api/` — route handlers
  - `app/api/auth/` — endpoints de autenticación
  - `app/api/user/` — endpoints del usuario autenticado
    - `app/api/user/push/` — push subscriptions Web Push/VAPID (vapid-key, subscription, click)
    - `app/api/user/notifications/` — inbox (listado paginado, mark-read, soft-delete, unread-count, preferencias)
    - `app/api/user/change-password/` — cambio propio (guard `validatePasswordChange`; TEMPORARY → ACTIVE post-commit)
    - `app/api/user/avatar/` — foto de perfil (POST multipart + DELETE idempotente; guard `guardUser`, MIME/tamaño validados, Blob con rollback si falla el UPDATE; fix Fase 2.5)
    - `app/api/user/tenant/` — selección de tenant (`resolve` POST emite la cookie firmada solo si `status='ACTIVE'` / DELETE la limpia; guard `guardUser`; anti-oráculo 404 — Fase Q)
  - `app/api/public/` — endpoints públicos de marketing (lectura cacheada + contact con rate limit y persistencia en `contact_messages` + `galleries/[key]` galería cacheada)
  - `app/api/admin/` — endpoints admin (guard + auditoría obligatorios)
    - `app/api/admin/marketing/` — CRUD del CMS (pages, sections, blog, products, categories, settings, revalidate)
    - `app/api/admin/notifications/` — settings globales (pushEnabled/inboxEnabled) + `broadcast` (envío manual: targets → inbox-first + push, `scope=subscribers` → solo push masivo) + `recent` (listado cross-user) + `[id]` (retracto admin, hard delete) — guard `notifications.manage` (fix Fase 2.7)
    - `app/api/admin/media/` — media library (GET list + POST upload, DELETE `[id]`; guard `media.manage`)
    - `app/api/admin/contacts/` — bandeja de contactos (GET list paginado + PATCH `[id]` triage; guard `contacts.view`)
    - `app/api/admin/galleries/` — galerías del CMS (GET/POST list-create, GET/PATCH/DELETE `[id]`, POST `images`, PATCH/DELETE `images/[imageId]`; guard `galleries.manage`)
    - `app/api/admin/users/` — gestión de usuarios (GET/POST list-create con temporaryPassword 1 vez, GET `[id]`, PATCH `role`, PATCH `status`; guard `users.manage`)
    - `app/api/admin/audit/` — visor de auditoría (SOLO GET list con filtros actor/action/from/to/category/targetUserId; guard `audit.view`; cero mutaciones)
    - `app/api/admin/tenants/` — CRUD de tenants (GET list + POST create con409 en slug duplicado, PATCH `[id]` name/status; guard `platform.tenants.manage`, audit en toda mutación; sin DELETE — la baja es `status=SUSPENDED`; Fase Q)
- `components/` — componentes React
  - `components/ui/` — primitivos shadcn/ui
  - `components/auth/` — UI de auth (Fase L): `login-form.tsx` (signIn credentials redirect:false → sesión → `postLoginPath`), `register-form.tsx`, `verify-email-form.tsx` (OTP + resend cooldown), `forgot-password-form.tsx` (email-only — SOLO pide el código; fix anti-account-takeover 2026-12-26), `reset-password-form.tsx` (2 pasos; el paso 2 envía `code` — el route lo valida y consume), `change-password-form.tsx` (Fase M: 3 campos, exige actual, éxito → sesión fresca + `postLoginPath`), `sign-out-button.tsx` (2 pasos: POST logout → signOut()), `auth-api-errors.ts` (mapAuthApiError puro status/código → clave dictionary)
  - `components/marketing/` — render público del CMS: `blocks/` (11 block types), `block-renderer.tsx`, `section-block.tsx` (dispatcher `DOMAIN_BLOCKS`), `block-states.tsx`, `post-content.tsx`
  - `components/layout/` — header/footer/nav públicos del CMS (server-driven desde settings; `header.tsx` client con drawer móvil vaul) + `theme-provider.tsx`/`theme-toggle.tsx` (dark mode vía next-themes, Fase 4)
  - `components/notifications/` — infraestructura push/inbox client: `service-worker-registrar.tsx` (registra `/sw.js`), `push-soft-prompt.tsx`, `preference-toggles.tsx`, `notification-badge.tsx`, `notification-dropdown.tsx`, `notification-item.tsx`, `notification-filters.tsx`, `empty-state.tsx`
  - `components/admin/marketing/` — editor admin del CMS (Stack Builder, forms, listados)
  - `components/admin/media/` — media library (`media-grid.tsx` browse/borrar/copy-URL + `upload-dialog.tsx`)
  - `components/admin/contacts/` — bandeja de contactos (`contacts-table.tsx` filtro/paginación + `contact-detail-dialog.tsx` triage + `contact-status-badge.tsx`)
  - `components/admin/notifications/` — back-office de notificaciones (`broadcast-form.tsx` envío manual con 3 modos + `recent-list.tsx` listado cross-user con retracto; fix Fase 2.7)
  - `components/admin/reports/` — gráficos de `/admin/reports` (`report-bar-chart.tsx`, único client component: BarChart genérico `{label,count}` con `role="img"` + empty state)
  - `components/admin/tenants/` — back-office de tenants (`tenants-table.tsx` + `create-tenant-dialog.tsx`; Fase Q)
  - `components/settings/` — área de cuenta `/settings` (`avatar-editor.tsx` subir/eliminar foto con compresión client-side; `profile-form.tsx` edición de nombre/teléfono vía `PUT /api/user/profile`; fix Fase 2.5 + hoja de ruta 2026-12-28)
  - `components/admin/csv-export-button.tsx` — botón de exportación CSV con estados busy/error (fix Fase 2.4; consume `downloadCsvPaged` de `lib/utils.ts`)
  - `components/admin/galleries/` — galerías del CMS (`gallery-list.tsx` tabla/create/delete + `gallery-panel.tsx` detalle de imágenes + `gallery-upload-dialog.tsx` file XOR url)
  - `components/admin/users/` — gestión de usuarios (`users-table.tsx` filtros/A12 + `create-user-dialog.tsx` temporaryPassword 1 vez + `user-actions.tsx` Select rol + lock/unlock AlertDialog)
  - `components/admin/audit/` — visor de auditoría (`audit-table.tsx` solo lectura, actorEmail via join O4, metadata JSON colapsable)
  - `components/preview/` — mockups efímeros (se eliminan al implementar)
- `hooks/` — hooks custom
  - `hooks/use-push-subscription.ts` — suscripción Web Push (VAPID, PushManager, pushsubscriptionchange)
  - `hooks/use-notifications.ts` — inbox client (lista paginada, unread polling 30s, mark-read, soft-delete, preferencias)
- `public/` — assets estáticos; `public/sw.js` es el Service Worker de push (estático, sin build)
- `lib/` — lógica de negocio
  - `lib/db/` — schema Drizzle + queries (`queries/marketing/` para el CMS, `queries/notifications.ts`, `queries/session-config.ts`, `queries/contacts.ts`, `queries/galleries.ts`, `queries/users.ts`, `queries/audit.ts`)
  - `lib/marketing/` — lógica del CMS: schemas Zod de block types, cache (`unstable_cache` + tags), slugs reservados, reorder
  - `lib/notifications/` — motor de notificaciones: `engine.ts` (inbox-first + dedup por groupId + dispatch), `events.ts` (tipos de evento), `priority.ts` (P1-P3 + TYPE_ICONS), `triggers.ts` (ejemplos: `account.welcome`, `account.email_verified`)
  - `lib/push/` — infraestructura Web Push: `sender.ts` (web-push + VAPID, manejo 404/410 → revoke), `preferences.ts` (canal/categoría), `push-log.ts` (log de envíos)
  - `lib/modules/harness/` — módulos del harness de validación: `risk-policy.ts` (tipos RiskLevel/RiskResult), `checkpoint.js` (retoma `--resume` + secuencia de gates con reuso), `impact.js`/`scope.js` (matriz diff→gates para `--impact`), `retry.js` (`--last-failed` para `--retry-failed`), `change-map.js` (parser de paths owned para `--impact <change_id>`), `checks/local.js` (checks de estado + `getChangedFiles`)
  - `lib/policy/` — reglas de riesgo: `risk-rules.js` (CJS, JSDoc types, patrones de archivos sensibles)
  - `lib/auth/` — guards, validaciones, schemas, funnel (`admin-guard.ts`, `password.ts`, `protected-routes.ts`, `post-login.ts` — `postLoginPath` puro: LOCKED→`/` · mustChange→`/change-password` (rama activa desde Fase M: claim derivado TEMPORARY+verificado) · TEMPORARY→`/verify-email` · ACTIVE+admin.access→`/admin` · resto→`/dashboard`)
  - `lib/audit/` — helpers de auditoría (20+ eventos: auth, avatar, terms, push, notifications, marketing) + `audit-categories.ts` (taxonomía de 7 categorías para el filtro `category` del visor — Fase 4)
  - `lib/pii/` — `mask.ts`: máscara de PII (Ley 21.719, Fase 4) aplicada al log central de errores de `lib/api-handler.ts`; `audit_logs` NO se enmascara por diseño (el email del actor/target es negocio)
  - `lib/tenant/` — `cookie.ts`: cookie firmada `tenant_slug` (HMAC-SHA256 + `timingSafeEqual`, fail-closed; sin bind de membresía — D1 no tiene `user_tenants`) — Fase Q; junto a `lib/db/tenant.ts` (resolución + `withTenant`) y `lib/db/queries/tenant-queries.ts` (CRUD sobre `public.tenants`)
  - `lib/api-docs/` — spec OpenAPI de endpoints
  - `lib/blob/` — cliente Vercel Blob REST (`client.ts`: `blobPut`/`blobDelete`/`isBlobConfigured`, x-api-version 12, override `BLOB_API_URL`)
  - `lib/rate-limit.ts` — rate limiting por IP
  - `lib/validations/notifications.ts` — schemas Zod para endpoints de notificaciones
  - `lib/validations/media.ts` — schemas Zod de media (4 MB, allowlist MIME sin SVG, list query)
  - `lib/validations/contacts.ts` — schemas Zod de contactos (triage PATCH ≥1 campo, list query limit/offset/status)
  - `lib/validations/avatar.ts` — schema del upload de avatar (JPG/PNG/WebP, ≤100KB — el archivo llega ya comprimido del client)
  - `lib/avatar-compression.ts` — compresión client-side del avatar (canvas → JPEG ≤150×150, cover centrado; sin sharp)
  - `lib/validations/galleries.ts` — schemas Zod de galerías (key slug, create/update ≥1 campo, XOR file/url con host `*.vercel-storage.com`, tope 20 imágenes; reusa allowlist/MAX de media)

### Caché del CMS de Marketing
- Las queries Drizzle (`lib/db/queries/marketing/*`) son puras y NO cachean.
- La caché vive en `lib/marketing/cache.ts`: `unstable_cache` con tags (`pages:${slug}`, `pages:all`, `posts`, `products`, `settings`, `navigation`, `galleries:all`, `galleries:${key}`) y TTL fallback 300s.
- Toda mutación admin revalida los tags de la entidad afectada vía `revalidateTag` (helper `invalidateForEntity`); invalidación manual: `POST /api/admin/marketing/revalidate`.
- Slugs reservados para `/[slug]`: `lib/marketing/reserved-slugs.ts` (login, register, admin, api, blog, shop, dashboard, settings, home, preview).
- Esquema de DB: enums `marketing_status` (draft/published) y `marketing_block_type` (11 block types — el undécimo es `gallery`, Fase H); tablas `marketing_pages`, `marketing_sections` (FK page cascade, índice page_id+sort_order), `marketing_posts`, `marketing_products` (FK categoría set null, índice category_id, `price` numeric → string en pg), `marketing_categories`, `marketing_settings` (PK key). Migración baseline: `drizzle/0000_*.sql`.

### i18n público (Fase K)

- **Proxy (locale solo por URL — D1)**: `proxy.ts` en raíz (Next 16: el file convention es `proxy.ts`, `middleware.ts` deprecado) con matcher `["/en", "/en/:path*"]` → rewrite al route ES existente + header `x-locale` **sobrescribiendo cualquier spoof del cliente** (`X_LOCALE_HEADER` de `lib/i18n/config.ts`). Sin cookies, sin `accept-language`, sin redirects, sin auth. `lib/i18n/paths.ts` resuelve el rewrite (`resolveProxyRewrite` → `null` para `/en-mexico`/`enfoo`; `/preview*` se sirve como `es` — D8). `es` sin prefijo es la fuente de verdad y nunca se escribe en la tabla de traducciones.
- **Librería `lib/i18n/`**: `config.ts` (LOCALES/DEFAULT/TARGET_LOCALES, puro y client-safe), `entity-fields.ts` (registry de las 6 entity types traducibles: page, section, post, product, category, settings — `canTranslateField` + `capabilityForEntity`), `server.ts` (`getLocale()` lee `headers()` **solo fuera** de funciones cacheadas — D2), `dictionaries/es.ts` + `dictionaries/en.ts` (parity de claves testada; ES replica los literals originales byte-idénticos — AC1) + `dictionaries/index.ts`, `locale-context.tsx` (LocaleProvider/useLocale), `seo.ts` (`localizedAlternates` x-default→es + ogLocale), `with-translations.ts` (merge por hoja anti prototype-pollution), `source-resolver.ts` (source de campos ES del panel admin), `invalidation.ts` (`tagsForTranslation`), `paths.ts` (detectLocale/localizePath/toggleLocaleHref).
- **Cache por locale con tags duales (D2/D3/D4)**: `lib/marketing/cache.ts` acepta `locale` **opcional default `'es'`** en `getCachedPage`/`getCachedPosts`/`getCachedProducts`/`getCachedNavigation` (firmas retrocompatibles: los call-sites existentes no se tocaron); la key incluye el locale y cada entrada declara **`[tagBase, localeTag(tagBase, locale)]`** — los tags base siguen siendo load-bearing para los handlers admin. Guard `es`: el camino por defecto jamás consulta `content_translations` (cero overhead). `getCachedSettings`/`getCachedGallery`/`getCachedPublishedPages`/`pagesAll` quedan **sin locale** (D6). Invalidación: mutaciones de contenido admin → `invalidateForEntity` (base + duales); admin de traducciones → **SOLO** `tagsForTranslation(...)` del locale mutado (D7/AC5).
- **Tabla `content_translations` (migración `drizzle/0009_chunky_roland_deschain.sql`)**: polimórfica sin FK (`entity_type` text, `entity_id` text — uuid O `marketing_settings.key`, `field` ruta dot, `locale`, `value` jsonb) con UNIQUE 4 `content_translations_unique_idx` + índice entidad. Queries puras en `lib/db/queries/translations.ts`; 8 schemas Zod en `lib/validations/translations.ts`. Admin: `/admin/translations` + `GET/PUT/DELETE /api/admin/translations` y `GET /api/admin/translations/entities` con **guard dinámico `capabilityForEntity` antes de parse** (`settings` → `marketing.settings`), audit y revalidación por locale; documentados en `lib/api-docs/spec.ts` y `lib/auth/protected-routes.ts`.
- **Seeds**: `pnpm run seed:i18n` → `scripts/seed-i18n-en.ts` **genérico** (cero copy propietario): recorre las 6 entity types con `listEntities`+`getSourceFields` y escribe filas EN marcadas `[EN] <fuente ES>` — entradas neutras pendientes de revisión humana — vía `buildRows` puro (valida registry, omite no-ops/fuente no-string, no pisa campos ya existentes) y upsert idempotente por la UNIQUE 4. Script manual/ops: no corre en build ni hooks; `es` nunca se escribe.
- **Switcher y chrome**: `components/layout/locale-switcher.tsx` (ES|EN como **anclas `<a>` reales** — sin `next/link`: la navegación soft a `/en` recibe de Next 16 un flight vacío porque el rewrite comparte árbol de ruta con la página actual, así que la navegación de documento completo es la que garantiza el locale servido; preserva path/search/hash, oculto en `/preview`) montado en `components/layout/footer.tsx`; `app/layout.tsx` emite `html lang={locale}` y ogLocale; `app/(public)/layout.tsx` envuelve en `LocaleProvider` con nav localizada. Sitemap duplica `/en/*` con `alternates.languages` (`buildSitemap(…, { alternates: true })`); `robots.ts` y `.env.example` **sin cambios** (D10).

### SEO Técnico + Domain Settings (Fase E)

- **`app/sitemap.ts`** — híbrido: rutas estáticas (`/`, `/blog`, `/shop`, `/login`, `/register`) + `/${slug}` (páginas `published` vía `listPublishedPages`/`getCachedPublishedPages`, tag `pages:all`) + `/blog/${slug}` (`getCachedPosts(500)` — límite explícito porque el default es 20) + `/shop/${slug}` (`getCachedProducts`). Builder puro exportado en `lib/marketing/sitemap-builder.ts` (`buildSitemap`/`buildRobots`/`getBaseUrl`) para unit tests. Excluye drafts (la query filtra) y slugs reservados (defensivo). **Nunca lanza**: try/catch → degrada a solo estáticas sin DB (R1). URLs absolutas: `NEXT_PUBLIC_BASE_URL` (fallback `http://localhost:3000`).
- **`app/robots.ts`** — `allow: "/"`, `disallow: ["/admin", "/api", "/dashboard", "/settings"]`, `sitemap: {BASE_URL}/sitemap.xml` (shape `MetadataRoute.Robots` de Next 16: `rules[]`).
- **`lib/marketing/domain-settings.ts`** — resolvers puros con orden **setting (DB) → env → literal** (D2) que **nunca lanzan**: `resolveContactEmail` (→ `DEFAULT_CONTACT_EMAIL`), `resolveGtmId` (`NEXT_PUBLIC_GTM_ID` → `null`), `resolveMaintenanceMode` (`=== true`) y `getPublicDomainSettings()` (try/catch → DB caída = defaults, AC3). **`""`/whitespace = unset** — `settingsSchema` permite `contact_email: ""` (O1: el form admin envía strings vacíos) para no 400ar el PATCH.
- **Keys de settings**: `contact_email`, `gtm_id`, `maintenance_mode` en `marketing_settings` (sin migración; regex de key ok) — persistidas por el PATCH existente `/api/admin/marketing/settings` (el filtro es `settingsSchema.partial()`; route intacto) y documentadas en `SettingsInput` (`lib/api-docs/schemas/marketing.ts`). `GET /api/public/settings/navigation` **no** expone domain settings (server-only).
- **GTM**: `components/analytics/google-tag-manager.tsx` (server component, snippet async + `<noscript>` iframe) renderizado en `app/(public)/layout.tsx`; `gtmId == null` → `null` = 0 tags (AC4). `contact_email` se muestra como `mailto:` opcional en el footer público.
- **`maintenance_mode`**: storage + resolver + toggle admin **sin aplicación** hasta v0.3 (D1 — helper text en el form).

### Push Notifications + Notification Inbox

- **Tablas DB** (4): `notifications` (inbox con type/priority/title/body/read/deletedAt/groupId), `push_subscriptions` (Web Push endpoints por usuario, status active/revoked), `push_click_events` (CTR analytics), `notification_preferences` (canal × categoría, UNIQUE userId+channel+category).
- **Enums DB** (5): `notification_type_enum`, `notification_priority_enum` (P1-P3), `notification_category_enum` (system/account/billing/marketing/social/custom), `push_subscription_status` (active/revoked), `notification_channel` (inbox/push).
- **Índices**: `notifications_user_deleted_idx`, `notifications_category_idx`, `push_subscriptions_user_endpoint_idx` (UNIQUE), `push_subscriptions_user_status_idx`, `push_subscriptions_status_idx`, `push_subscriptions_endpoint_idx`, `push_click_events_user_clicked_idx`, `notification_preferences_user_channel_category_idx` (UNIQUE).
- **Migraciones**: `0000_narrow_puff_adder.sql` (baseline + marketing), `0001_romantic_gambit.sql` (avatar + terms), `0002_slippery_satana.sql` (session_config TTL), `0003_tired_tenebrous.sql` (notifications + push).
- **Engine**: `lib/notifications/engine.ts` — inbox-first (siempre persiste), dedup por `groupId` (ventana 24h), dispatch a canales habilitados según preferencias.
- **Push sender**: `lib/push/sender.ts` — web-push + VAPID, manejo 404/410 → revoke automático de suscripción.
- **Feature flags**: `lib/notifications/feature-flags.ts` (`isInboxEnabled`, `isPushEnabled`) con patrón cache de marketing.

### Media Library (Fase C)

- **Tabla DB**: `uploaded_files` (id, filename, originalName, mimeType, sizeBytes, storagePath, blobUrl, uploadedBy FK→users `set null`, createdAt, updatedAt) + índices `uploaded_files_uploaded_by_idx`, `uploaded_files_created_at_idx`. Migración `0005_regular_betty_ross.sql` **pendiente de apply** (convención Fase B: sin DATABASE_URL); verificar columnas en `information_schema.columns` tras `pnpm run db:migrate`.
- **Queries**: `lib/db/queries/files.ts` — `createFile`, `listFiles` (limit/offset + `ILIKE search` sobre originalName), `getFileById`, `deleteFile` (puras, sin caché).
- **Storage**: `lib/blob/client.ts` — Vercel Blob REST v12 sin SDK (cero dependencias): `blobPut` (pathname server-side `media/{YYYY}/{MM}/{uuid}-{slug}` + random suffix + retry 2 intentos solo en errores retryables), `blobDelete` (idempotente por URL), `isBlobConfigured()`.
- **Endpoints**: `GET /api/admin/media` (200 `{files,total}` / 400), `POST /api/admin/media` (201 / 400 MIME sin SVG / 413 >4 MB / 502 blob / 503 sin token / 500 con rollback blob↔DB), `DELETE /api/admin/media/[id]` (200 / 404 / 502 con fila intacta) — guard `guardAdmin(session, 'media.manage')` + auditoría vía `auditCreate`/`auditDelete` (`uploaded_file`).
- **UI**: `/admin/media` (server component `validateAdmin('media.manage')` → EDITOR recibe redirect a `/dashboard`); grid con búsqueda/paginación/copy-URL, upload dialog, banner + upload deshabilitado si `!isBlobConfigured()` (degradación controlada: GET opera solo con DB).
- **Docs**: entries en `lib/api-docs/paths/admin-media.ts` + `lib/api-docs/schemas/media.ts` (compose en `spec.ts`).

### Media forense (Fase Q — dedup + provenance)

- **5 columnas en `uploaded_files`** (migración `drizzle/0011_lyrical_firestar.sql` **pendiente de apply** — orden 0010 → 0011 en deploy): `sha256 varchar(64)` NULL (hex crudo; NULL = fila pre-existente), `exif_lat`/`exif_lng` doublePrecision, `exif_taken_at` timestamp (advisory, nunca bloquea), `provenance varchar(20) NOT NULL DEFAULT 'UNVERIFIED'` (**varchar, no pgEnum** — sin ALTER TYPE en deploy; el SQL sale con `DEFAULT … NOT NULL` → backfill 0 downtime en filas viejas). Índice parcial único `uploaded_files_sha256_unique` (`WHERE sha256 IS NOT NULL`): NULLs no compiten; dos INSERT simultáneos idénticos → 23505. Sin jsonb, sin backfill de sha256 (out-of-scope: dedup retroactivo = follow-up).
- **Lib forense**: `lib/media/metadata.ts` (`extractMediaMetadata` — `exifr.parse(buffer,{gps:true})` **sin `pick`**, sin sharp, try/catch → `null`, nunca lanza) + `lib/media/forensics.ts` (`classifyProvenance` pura; `MediaProvenance` = TRUSTED | SUSPICIOUS | OLD_PHOTO | UNVERIFIED; `maxAgeDays` default 7). Precedencia estricta **SUSPICIOUS** (fecha futura >24h o lat ∉ [-90,90] / lng ∉ [-180,180]) > **OLD_PHOTO** (>7d) > **TRUSTED** (fecha y/o GPS en umbrales) > **UNVERIFIED**. **`DUPLICATE` jamás se persiste** — es estado de respuesta del endpoint.
- **Dedup en `POST /api/admin/media`** (orden anti-huérfanos): parse → buffer → `createHash("sha256")` → `getFileBySha256` → **409 `{error:"DUPLICATE", existingFile:{id,blobUrl,originalName,createdAt}}` ANTES de `blobPut`** (duplicado nunca gasta storage) → exif → classify → blobPut → `createFile(+5 campos)` → audit(+`sha256`,`provenance`) → 201. Race: índice único → catch `isUniqueViolation` (23505, patrón galleries) → blobDelete + re-fetch → 409; re-fetch vacío → 500. `blobUrl` puede ser null en filas viejas → el UI omite el link. Upload por URL N/A (endpoint solo multipart — DD2). **Known-issue O2 sin tocar**: el `auditCreate` vive dentro del try del INSERT (bug latente preexistente, fuera de alcance).
- **UI**: badge de provenance por tile en `media-grid.tsx` (`absolute left-2 bottom-2`, `right-2 top-2` reservado a botones hover; TRUSTED verde / OLD_PHOTO ámbar / SUSPICIOUS rojo / UNVERIFIED neutro, `aria-label`); `upload-dialog.tsx` rama 409 → Sonner "Archivo duplicado — ya existe en la biblioteca" sin recargar.
- **Dep**: **+`exifr ^7.1.3`** (única dep nueva de la fase, pure JS; UMD `main` → funciona en ts-jest sin tocar jest.config).
- **Docs/tests**: 409 + campos nuevos en `lib/api-docs/` (POST media); tests `media-forensics` (fixtures EXIF en `tests/fixtures/`), `uploaded-files-forensics-schema`, `media-dedup.spec` (SQL real) y E2E badge/duplicado.

### Rúbricas / Evaluaciones (Fase R)

- **Tablas DB** (6 + 2 enums, migración `drizzle/0012_fluffy_chameleon.sql` **pendiente de apply en Neon** — idx 12 cronológico): `rubrics` (status `rubric_status` draft/active/archived, archivar = soft, **sin DELETE**), `rubric_levels` (4 niveles fijos creados en la tx: Excelente 4 / Bueno 3 / Aceptable 2 / En desarrollo 1), `rubric_criteria`, `rubric_descriptors` (UNIQUE criteria+level), `evaluations` (status `evaluation_status` draft/published, `version` solo en publicadas, `totalScore`/`maxScore` denormalizados, índice único parcial `(subject, rubric, version) WHERE published` anti-carrera), `evaluation_scores` (FKs **sin cascade** a criteria/levels → historial protegido).
- **Motor puro** (`lib/rubric/`, cero imports de db/renderer): `score.ts` (`computeMaxScore`/`computeTotalScore`/`validatePublish`), `radar.ts` (ND-11: `dimensions: string[]` = criterios, ≤8 renderizables, sin `RADAR_DIMENSIONS`), `evolution.ts` (`computeTrend` + `groupByRubric`), `branding.ts` (R2, ver abajo).
- **Capability/guards**: `rubrics.manage` = SUPER_ADMIN + ADMIN (EDITOR excluido, ND-9) en `lib/auth/role-utils.ts`; `guardAdmin(session,'rubrics.manage')` en las 13 rutas admin (12 + PDF), `guardUser` + ACTIVE en las 2 rutas del sujeto; 14 entries en `lib/auth/protected-routes.ts`.
- **Queries**: `lib/db/queries/rubric.ts` (tx de creación rúbrica→niveles→criterios→descriptors, conteos correlacionados, **ND-4 `RUBRIC_LOCKED`** al editar matriz con evaluaciones) y `lib/db/queries/evaluations.ts` (`publishEvaluation` en tx: hard-block `INCOMPLETE` + `version = COALESCE(MAX,0)+1` + UPDATE condicionado a `draft` (ND-13) → 23505 capturado fuera → `VERSION_CONFLICT`; serie `version ASC NULLS LAST`, cobertura advisory).
- **API (14 ops documentadas en `lib/api-docs/spec.ts`)**: rubrics 4 + evaluations 8 (list/create/get/patch/publish/series/coverage/**pdf**) + user 2. Todos `runtime=nodejs`, Zod `safeParse`→400, 500 genérico, audit post-commit en mutaciones (`lib/audit/events-rubrics.ts`).
- **UI**: `/admin/rubrics` (lista + filtro estado + `RubricFormDialog` título/criterios×4 descriptors + `RubricMatrixEditor` en `?r={id}` con `key`) y `/admin/evaluations` (lista + creación con selectores de sujetos ACTIVE vía `listUsers` y rúbricas active vía `listRubrics` — **0 endpoints nuevos** + `EvaluationScorer` en `?e={id}`: total en vivo con `computeTotalScore`, cobertura, guardar/publicar con feedback de versión/warnings/`missingCriteria`, `SeriesPanel` con tendencia, botón PDF). Nav admin +2 links condicionales `hasCapability(role,'rubrics.manage')` (patrón D11, iconos lucide ClipboardList/ClipboardCheck).
- **PDF (D3)**: dep **`@react-pdf/renderer ^4.9.0`** (2ª dep del roadmap, server-only, sin deps nativas) → `lib/rubric/pdf.tsx` (`generateEvaluationPdf` → `renderToBuffer`, barra de marca, radar ≤8 criterios, **fallback de iniciales** si no hay logo o el logo es SVG data-URL — react-pdf no rasteriza SVG) + `GET /api/admin/evaluations/[id]/pdf` (200 `application/pdf` + `Cache-Control: no-store`, 400 draft, 404).
- **Branding (D4 + ND-2)**: claves `brand_color` (default `#3b82f6`) y `brand_logo_url` (default null) en `marketing_settings` — añadidas como **opcionales** a `settingsSchema` (`lib/marketing/schemas/entities.ts`; Zod strippeaba claves desconocidas) y al form de settings admin (sección "Branding de evaluaciones (PDF)"). Lectura en `lib/rubric/branding.ts` (`resolveBrandColor`/`resolveBrandLogoUrl`/`resolveBrandName`/`getBrandSettings` — nunca lanza, patrón `domain-settings.ts`). **`.env.example` sin cambios (ND-10)**.
- **Tests**: unit motor/validations/branding + **smoke `%PDF` real** (`tests/unit/rubric/pdf-smoke.test.ts`, `renderToBuffer` sin red) + `tests/unit/api-docs-rubric-ops.test.ts` (14 ops spec ↔ rutas + 0 deriva de dominio) + publish-tx con SQL real (PG local, skip sin `DATABASE_URL`) + API guard/happy (`tests/api/admin/{rubrics,evaluations}/*`, `pdf-happy.spec.ts`) + E2E `tests/e2e/admin-rubrics.spec.ts` (crear→activar→evaluar→scores→publicar v1→descarga PDF `%PDF`).
- **Jest + ESM (R2)**: `@react-pdf/renderer` es ESM-only (`"type":"module"`) y jest corre en CJS → `jest.config.js` transforma los `.js` de `node_modules` con `scripts/jest-node-transform.js` (SWC de Next, cero deps nuevas), resuelve subpaths ESM-only de `@react-pdf/*` vía `scripts/jest-resolver.js` (reintento con condición `import` solo para ese prefijo) y `transformIgnorePatterns: []`. El código del repo sigue en ts-jest.



### Contactos (Fase D)

- **Tabla DB**: `contact_messages` (id, name ≤200, email ≤255, message text, status enum `contact_status` (new/contacted/closed) default 'new', notes text nullable, createdAt, updatedAt) + índice `contact_messages_status_created_idx` (status+createdAt). Sin FK a `users` (visitantes anónimos). Migración `0006_*.sql` **pendiente de apply** (convención Fase B/C); verificar columnas en `information_schema.columns` tras `pnpm run db:migrate`.
- **Queries**: `lib/db/queries/contacts.ts` — `createContactMessage`, `listContactMessages` (limit/offset + filtro status, clamp 1..100 default 50), `getContactMessageById`, `updateContactTriage` (patch parcial, renueva updatedAt) (puras, sin caché).
- **Validations**: `lib/validations/contacts.ts` — `contactTriageSchema` (≥1 campo vía superRefine, notes ≤2000 nullable), `contactListQuerySchema` (limit/offset/status).
- **Endpoints**: `POST /api/public/contact` persiste en `contact_messages` + audit CREATE con actor nulo (best-effort: audit falla → 200 igual; INSERT falla → 500 genérico, rate limit intacto), retrocompat `{ok:true}`; `GET /api/admin/contacts` (200 `{contacts,total}` / 400), `PATCH /api/admin/contacts/[id]` (200 / 400 ≥1 campo / 404) — guard `guardAdmin(session, 'contacts.view')` (EDITOR excluido) + audit UPDATE (entity `contact_message`, action `contact_status_changed`). **Sin DELETE** (historial por diseño).
- **UI**: `/admin/contacts` (server component `validateAdmin('contacts.view')` → EDITOR recibe redirect a `/dashboard`); tabla con filtro por status, paginación offset y modal de triage (Sonner); banner "Migración pendiente" si la tabla no existe (degradado O4, sin 500).
- **Docs**: entries en `lib/api-docs/paths/admin-contacts.ts` + `lib/api-docs/schemas/contacts.ts` (compose en `spec.ts`); `lib/api-docs/paths/public-marketing.ts` actualizado (persistencia + 500).

### Galerías (Fase H)

- **Tablas DB**: `galleries` (id uuid, `key` varchar(100) unique, `name` ≤200, `description` text nullable, createdAt, updatedAt) + `gallery_images` (id, `galleryId` FK→galleries `cascade`, `url` ≤500, `alt` ≤300 default `''`, `sortOrder` int default 0, `isActive` bool default true, createdAt; índices único `galleryId+url` y `galleryId+sortOrder`). Enum `marketing_block_type` += `'gallery'` (al final → 11 values). Migración `drizzle/0007_tiny_mercury.sql` **pendiente de apply** (convención Fase B: sin DATABASE_URL); verificar columnas en `information_schema.columns` tras `pnpm run db:migrate`.
- **Capability**: `galleries.manage` (SUPER_ADMIN/ADMIN) — fuente única `lib/auth/role-utils.ts`; guard parametrizado `guardAdmin(session, 'galleries.manage')` / `validateAdmin('galleries.manage')`.
- **Queries**: `lib/db/queries/galleries.ts` — 12 funciones puras (create/list/get/update/delete galleries + images con conteos `imageCount`/`activeImageCount`, `nextSortOrder`), patrón `queries/files.ts`.
- **Validations**: `lib/validations/galleries.ts` — `GALLERY_KEY_REGEX` (slug inmutable), `GALLERY_MAX_IMAGES=20`, `galleryCreateSchema`/`galleryUpdateSchema` (≥1 campo), `galleryImageUpdateSchema`, `galleryImageUrlSchema` (https + host `*.vercel-storage.com`), re-export de `MAX_MEDIA_BYTES`/`MEDIA_MIME_ALLOWLIST` de media.
- **Endpoints admin**: `GET/POST /api/admin/galleries` (200 `{galleries,total}` / 201 / 400 / 409 key), `GET/PATCH/DELETE /api/admin/galleries/[id]` (DELETE con blob cleanup best-effort solo de URLs con `/galleries/` — D10), `POST .../images` (multipart file XOR url; 409 unique, 413 >4 MB, 502 blob, 503 sin token, rollback blob↔DB), `PATCH/DELETE .../images/[imageId]` (502 si blob propio falla) — guard `galleries.manage` + audit (`gallery`/`gallery_image`) + `revalidateMarketing(invalidateForEntity("gallery", key))` en cada mutación.
- **Endpoint público**: `GET /api/public/galleries/[key]` con `getCachedGallery` + `PUBLIC_CACHE_HEADERS` (sin auth ni rate limit — D6); 200 con solo imágenes activas, `images: []` si no hay activas, 404 key desconocida.
- **Cache**: `galleryTag(key)` = `galleries:${key}` + `CACHE_TAGS.galleriesAll` + entidad `"gallery"` en `invalidateForEntity` (`lib/marketing/cache.ts`).
- **UI**: `/admin/galleries` (server component `validateAdmin('galleries.manage')` → EDITOR/USER redirect); `gallery-list.tsx` (tabla + search + paginación + create dialog + delete confirm Sonner, selección via `?g={id}`), `gallery-panel.tsx` (rename/descripción, grid de imágenes con alt, toggle `isActive`, reorder ↑↓ = 2 PATCH de swap, delete), `gallery-upload-dialog.tsx` (file XOR url); banner degradado sin `BLOB_READ_WRITE_TOKEN` (upload deshabilitado, CRUD DB operativo); nav "Galerías" en `app/admin/layout.tsx`.
- **Block público (11º)**: `gallerySchema` en `BLOCK_TYPE_REGISTRY` (config `{ galleryKey, title?, subtitle? }`); block server `components/marketing/blocks/gallery.tsx` (`getCachedGallery` → null si vacío) + `gallery-carousel.tsx` (crossfade opacity, dots `aria-current`, keyboard ←/→, a11y, `unoptimized` aspect 16/9); preview client en `BLOCKS`; dispatcher server `components/marketing/section-block.tsx` (`DOMAIN_BLOCKS = { gallery }` con fallback a `BlockRenderer`); form admin `section-type-forms/gallery-form.tsx` (dropdown de galerías).
- **Docs**: entries en `lib/api-docs/paths/admin-galleries.ts` (8 ops) + `lib/api-docs/paths/public-galleries.ts` + `lib/api-docs/schemas/galleries.ts` (compose en `spec.ts`).

### Back-office Users + Audit (Fase M)

- **Cero migraciones (AC5)**: no se toca `lib/db/schema.ts` ni `drizzle/`. Lectura/escritura sobre `users` y `audit_logs` existentes; el claim `mustChangePassword` es **derivado del JWT** (`status === 'TEMPORARY' && emailVerifiedAt != null`, `lib/auth/must-change.ts`), recalculado por request en el callback `jwt` (que ya relee la DB) → sesiones vivas se corrigen solas.
- **7 endpoints** (guard `users.manage`/`audit.view` = solo SUPER_ADMIN, audit en toda mutación):
  - `GET/POST /api/admin/users` — list paginado (`userListQuerySchema`: limit 1..100 / offset / search ILIKE escapado / role / status) + create `adminCreateUserSchema` (4 roles, sin phone/status): el password temporal (16 chars, **triplet A-Z/a-z/dígito garantizado** — fix O1) lo genera el servidor, se hashea con bcrypt y el claro se emite **SOLO en el 201**; el usuario nace `TEMPORARY` + `emailVerifiedAt = now()` (D3). 409 `EMAIL_TAKEN` case-insensitive.
  - `GET /api/admin/users/[id]` — 200/404 (uuid malformado → 404, el lookup no filtra formato).
  - `PATCH /api/admin/users/[id]/role` — orden estricto 404 → `canAssignRole` (defensivo) → 409 `SELF_DEMOTE` (`wouldSelfDemote`) → 409 `LAST_SUPER_ADMIN` (`wouldDemoteLastSuperAdmin` + `countSuperAdmins`); O2: `updateUserRole` null → 404. Sin `auditRoleChanged` — usa `auditUserUpdated(field='role', from, to)`.
  - `PATCH /api/admin/users/[id]/status` — input `["ACTIVE","LOCKED"]` (sin TEMPORARY: el admin no re-verifica emails); 409 `SELF_LOCK` / `LAST_SUPER_ADMIN`; D9: el lock surte efecto en el **siguiente request** del lockeado (el `jwt` callback relee status → guards rechazan LOCKED), sin tocar `sessions`.
  - `GET /api/admin/audit` — SOLO GET (cero mutaciones): filtros `actorId/action/from/to` (`auditListQuerySchema`, `z.coerce.date` → fecha inválida = 400 Zod); `listAuditLogs` con **join aditivo `leftJoin users` → `actorEmail`** (O4, sin migración).
  - `POST /api/user/change-password` — guard `validatePasswordChange` (401 sin sesión / 403 LOCKED / 403 TEMPORARY sin claim); exige el password actual (D7: `changePasswordSchema` + `verifyAndUpdatePassword` bcrypt.compare; fallo → 400 `PASSWORD_INCORRECT` genérico); si era TEMPORARY → `status → ACTIVE` post-commit (D2, fin de la derivación mustChange); audit `auditChangePassword`.
- **Queries**: `lib/db/queries/users.ts` (`listUsers`/`countUsers` con where compartido + ILIKE escapado, `getUserByIdSafe`, `createUserByAdmin` (hash ya calculado, email lowercase), `updateUserRole`/`updateUserStatus` por id con `.returning` de **columnas seguras sin `passwordHash`**) y `lib/db/queries/audit.ts` (`listAuditLogs`/`countAuditLogs` con alias del contrato `actorId→userId`, `action→actionType` + join O4).
- **Validations**: `lib/validations/user.ts` (reescrito: `ROLES` 4 values, `adminCreateUserSchema`, `userRoleSchema`, `userStatusSchema` sin TEMPORARY, `userListQuerySchema`; `userAdminUpdateSchema` eliminado) + `lib/validations/audit.ts`.
- **UI**: `/admin/users` (`validateAdmin('users.manage')` + fetch inicial real; `users-table.tsx` filtros rol/estado por URL con **A12 re-mount por `key`**, `create-user-dialog.tsx` muestra `temporaryPassword` UNA vez con Copy + aviso "no volverá a mostrarse", `user-actions.tsx` Select de rol + lock/unlock con AlertDialog; 409 → Sonner con mensaje del código) y `/admin/audit` (`validateAdmin('audit.view')`; `audit-table.tsx` actor email + filtros action + metadata JSON colapsable con `<details>`); nav condicional D11 en `app/admin/layout.tsx` (`hasCapability(role, 'users.manage'/'audit.view')`).
- **Flujo de cambio forzado**: admin crea usuario → login (authorize OK, TEMPORARY no bloquea) → `jwt`: mustChangePassword=true → `postLoginPath` → `/change-password` (`app/(public)/change-password/` — D10, chrome público; `change-password-form.tsx` con helper text "contraseña temporal del administrador") → `POST /api/user/change-password` → ACTIVE → siguiente request: claim=false → `/dashboard` (o `/admin` si tiene `admin.access`).
- **D4**: **sin DELETE de usuarios** (ni hard ni soft — no existe `deleted_at` y no se migra); la baja operativa es `status='LOCKED'`.
- **Docs**: 7 ops en `lib/api-docs/paths/{admin-users,admin-audit,user-change-password}.ts` + `schemas/{users,audit}.ts`; 7 entradas en `lib/auth/protected-routes.ts`.

### Terms & Hardening de sesión (Fase N)

- **Cero DDL**: todo opera sobre `terms_versions`/`user_terms_acceptance` (migración 0001) y `session_config` intacta (D1 — sin columna `step_up_actions`; 2 acciones sensibles hardcodeadas, YAGNI). Seed manual idempotente: `pnpm run seed:terms` (skip si ya hay versión vigente; sin SUPER_ADMIN ⇒ warn + exit 0).
- **Step-up re-auth (D3/D4/D5)**: cookie httpOnly **firmada HMAC** `step_up_verified` (`userId:epochMs.hex`, `lib/auth/step-up.ts`) seteada por `POST /api/auth/step-up/verify` (sesión → 403 LOCKED → 400 body → 429 rate-limit por IP → bcrypt compare ⇒ 400 genérico ⇒ audit `STEP_UP_VERIFIED` + cookie Max-Age `STEP_UP_TTL_MINUTES`). El callback `jwt` la lee por request (vía `next/headers` — `@auth/core` 0.41.3 no inyecta `request`) y expone `session.user.stepUpVerifiedAt`; `requireStepUp(session)` (guard puro con TTL) se consume tras `guardAdmin` en `PATCH /api/admin/users/[id]/role|status` → 403 `STEP_UP_REQUIRED`. **No aplica** a `change-password` (D5: ya exige el password actual). UI: `useStepUp` + `step-up-modal` (no dismissible) en `user-actions.tsx` — el 403 abre el modal y tras verificar se reintenta el MISMO PATCH.
- **Terms end-to-end (D2/D6–D8/D11)**: capability de admin = `marketing.settings` (EDITOR excluido, matriz intacta). 9 ops: admin `GET/POST /api/admin/terms`, `PATCH [id]` (draft-only, 409 `ALREADY_PUBLISHED`), `POST [id]/publish` (vigente único por tx, idempotente, audit `TERMS_VERSION_PUBLISHED`), `GET [id]/acceptances` (join users); user `GET /api/user/terms/status` (graceful: TEMPORARY/sin versión/DB caída ⇒ false) + `POST /api/user/terms/accept` (solo ACTIVE; 400 `VERSION_NOT_CURRENT` si no es la vigente; idempotente, audit `TERMS_ACCEPTED` solo la primera); público `GET /api/public/terms/current` (s-maxage=300, degrada `{version:null}`). Enforcement: claim `requiresTermsAcceptance` (solo true para ACTIVE) → `redirectIfTermsPending()` server-side en `app/(app)/layout` y `app/admin/layout` (D6: no bypasseable; admin acepta sin bypass) + rama `requiresTermsAcceptance` en `postLoginPath` + **modal forzado** en `/terminos-y-condiciones` (slug reservado; sin X/backdrop-close; checkbox → accept → `router.refresh()` limpia el claim). Queries en `lib/db/queries/terms.ts` (10 funciones); schemas `lib/validations/terms.ts`.
- **Cookie consent (D9)**: `lib/analytics/consent.ts` (cookie 365d SameSite=Lax `cookie_consent` + localStorage espejo + dataLayer `consent_update`) + banner `components/analytics/cookie-consent.tsx` (Aceptar/Rechazar, sin X; accept ⇒ `reload()`). Gate **server-side** en `app/(public)/layout.tsx`: `cookies().get(CONSENT_COOKIE)` ⇒ `<GoogleTagManager gtmId={consent==="accepted" ? gtmId : null}>` — sin aceptar, 0 tags (el componente GTM de Fase E intacto).
- **Idle timeout (F2)**: `hooks/useIdleTimeout.ts` lee `NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES` (**default 0 = off, 0 listeners**); >0 ⇒ `setTimeout` reiniciado por actividad (throttle 1s) → `signOut({ redirectTo: "/login?reason=idle" })`. Montado vía `components/auth/idle-timeout-wrapper.tsx` en ambos layouts privados.
- **i18n**: dictionaries es/en con `cookieConsent.*`, `terms.*` (página + modal público) y `auth.stepUp.*` (parity test). La UI admin de términos usa literals ES (convención de todo el back-office).
- **Docs/guards**: 9 ops en `lib/api-docs/paths/{admin-terms,user-terms,public-terms,auth-step-up}.ts` + `schemas/terms.ts` (compose en `spec.ts`); `lib/auth/protected-routes.ts` con flags `stepUp: true`/sección terms.

### Borradores versionados (Fase J)

- **Tablas DB**: `marketing_section_drafts` (id uuid PK **id-equality** = reutiliza el uuid live como `id` + `sectionId` FK→marketing_sections SET NULL, `pageId` FK→marketing_pages CASCADE, blockType reusa `marketing_block_type`, config jsonb, sortOrder; UNIQUE `(pageId, sectionId)` + índice `(pageId, sortOrder)`) + columna `marketing_pages.draft_started_at` (nullable — "borrador vacío" ≠ "sin borrador"). **`marketing_sections` queda INTACTA** (uuids live estables). Migración `drizzle/0008_fluffy_maddog.sql` **pendiente de apply** (convención sin DATABASE_URL); verificar columnas en `information_schema.columns` tras `pnpm run db:migrate`.
- **Modos** (`resolveSectionsTarget` en `lib/marketing/draft-resolver.ts`): página `draft` → escritura en live (**camino byte-igual** al pre-Fase J); `published` sin borrador → live + auto-init (1ª mutación clona live→draft en la MISMA tx); `published` con borrador → escritura en draft. Un solo borrador por página; último-write-wins entre editores (OT out of scope).
- **Orden de locks (invariante anti-deadlock)**: toda tx que toque más de una tabla adquiere locks en orden estricto `marketing_pages` (FOR UPDATE) → `marketing_section_drafts` → `marketing_sections`. `promoteDraft` y el auto-init lockean la página PRIMERO (O1: el auto-init lo hace como primera statement de la tx, no al final).
- **Revalidación**: solo el camino live SIN auto-init revalida (idéntico al pre-Fase J). Auto-init y mutaciones draft: cero revalidación. Publish revalida SOLO tras commit y SOLO si `promoted`. Discard: nunca. Regla única: el caller revalida cuando `runDraftMutation` devuelve `draft === false`.
- **Endpoints admin**: `POST /api/admin/marketing/pages/[id]/draft/publish` (promote atómico: uuids live preservados → INSERT nuevas → DELETE huérfanas → saneo; idempotente sin 409 — FOR UPDATE serializa; respuesta `{ ok, hasDraft:false, promoted, stats }`; audit `marketing_page_draft` + revalidación solo si `promoted`, post-commit) y `POST /api/admin/marketing/pages/[id]/draft/discard` (`{ ok, hasDraft:false }` idempotente; audit DELETE post-commit solo si descartó; cero revalidación) — ambos `guardAdmin(session, 'marketing.content')`. Mutaciones de secciones draft-aware con flag aditivo `draft` + metadata `{ draft: true }`; `GET /pages/[id]` devuelve `hasDraft` y con borrador las filas draft en `sections` (O3); `PATCH /pages/[id]` al despublicar con borrador ejecuta `clearDraft` en la MISMA tx (audit `discard_on_unpublish`).
- **Audit**: auto-create/publish/discard usan la entidad `marketing_page_draft` (acción en metadata); la auditoría NUNCA participa en la tx — emisión post-commit (`auditDraftAutoCreate` en `draft-resolver.ts`, nunca lanza).
- **UI/preview**: `page-editor.tsx` banner "Publicar borrador"/"Descartar" (AlertDialog) solo con `hasDraft && status==='published'`; server `pages/[id]/page.tsx` swappea secciones a draft (O2); `/preview/[id]` draft-aware post-guards con badge sticky "Borrador — no publicado" (distinto de "Borrador" por status).

### Domain blocks inyectables (Fase F — blueprint)

Mecanismo opcional (Q16 / `--domain-block <name>`) para agregar **domain blocks**: server components que leen tablas de dominio propias con caché tags, comportándose como un block más del CMS. El skeleton **no** incluye el dominio: la plantilla vive en `blueprint/templates/domain-blocks/<name>/` (ejemplo `profiles`) y `scripts/init-project.mjs` la inyecta en el clon (fresh clone o inyección-only sobre clon existente).

- **Doble registro** (consecuencia de `"use client"` en `block-renderer.tsx`): el block server (`ProfileGridBlock`, async + DB) se registra en `DOMAIN_BLOCKS` de `components/marketing/section-block.tsx` (dispatcher server que parchea solo `app/(public)/page.tsx` y `app/(public)/[slug]/page.tsx`, con fallback a `BlockRenderer`); el preview client sin DB (`ProfileGridPreview`) se registra en `BLOCKS` + `section-type-forms/index.tsx` (label, form, `defaultBlockConfig`). El selector admin y la API (`z.enum` de secciones) se alimentan de `BLOCK_TYPE_REGISTRY` → ningún toque extra.
- **`anchors.json` es la fuente única** de la inyección (16 ops replace/replaceAll + 1 append + 9 copies), consumida por el script (ejecuta) y por el drift guard `tests/unit/blueprint-domain-blocks.test.ts` (valida `find` ×`expectCount` y "replace no pre-aplicado" contra el baseline en cada gate `unit`). Si el baseline cambia una línea ancla, el test falla y template+baseline se actualizan en la misma PR.
- **Flujo en el clon**: copies + ops → `pnpm install` → `db:generate` (offline; graceful con instrucción manual si falla; verificación warn de `_journal.json` + SQL con `ADD VALUE 'profile_grid'` y `CREATE TABLE "domain_profiles"`) → `db:migrate` (graceful sin `DATABASE_URL`) → seed idempotente (count-guard, nunca aborta). Idempotencia: registry ya contiene el block → skip total; op ya aplicada → skip; ancla ausente → error fatal accionable (id-op + archivo).
- **`.validation/injected`**: marker que escribe el script en el clon tras inyectar; el drift guard salta allí las aserciones de "baseline limpio" (`INJECTED` → `describe.skip`), porque en el clon el baseline ES el clon parcheado (11 keys).
- **En el skeleton**: cero diff en `drizzle/` ni `lib/db/schema.ts` (el valor de enum y la tabla existen solo como contenido de template); `tsconfig.json` excluye `blueprint/templates` para que los snippets inertes no rompan el typecheck.
- **Sin endpoint nuevo**: el block lee DB directo desde el server component; la tolerancia del renderer (blockType desconocido → `null` público / error box admin) no se toca. Renombrar el ejemplo a un dominio real: checklist en `blueprint/templates/domain-blocks/profiles/README.md`.

### Tooling/Infra (Fase O)

- **`pnpm run db:verify`** (`scripts/verify-migration-columns.js`): verifica con `information_schema.columns` las columnas ADD COLUMN de las últimas migraciones del journal (`drizzle/meta/_journal.json`) — automatiza la obligación de AGENTS.md tras `db:migrate`. Exit 0 OK · 1 columna faltante · 2 sin `DATABASE_URL`. Exports puros `parseAddColumns`/`selectMigrations` testeados en `tests/unit/db-verify.test.ts`.
- **Backup Neon→Blob**: `scripts/db-backup.sh` + `.github/workflows/db-backup.yml` (cron 05:00 UTC): `pg_dump -Fc --no-owner --no-acl | gzip` → verificación de integridad (`gzip -t` + `pg_restore --list`) → PUT a Vercel Blob → retención 14 días. **`DRY_RUN=1`** valida dump+integridad sin upload/prune (bypasa checks de env, fallback `DATABASE_BACKUP_URL:-$DATABASE_URL`). El workflow hace **skip-warn** si faltan secrets (run verde con `::warning::`, patrón degradado de `post-deploy.yml`). Secret nuevo: `DATABASE_BACKUP_URL` (Direct/unpooled — pg_dump NO funciona con -pooler).
- **Smoke + gate CI-del-sha (post-deploy)**: `scripts/smoke-lib.js` (CJS puro, checks `health` json-sha + `home` marker) y `scripts/smoke.mjs` — si se provee `--sha`/`$GITHUB_SHA`, `/api/health` debe devolver ese sha (deploy viejo = FAIL). **Gate G1** en `post-deploy.yml`: `gh api … | scripts/select-validate-check.js` en **polling ×50 ≈17 min** esperando la CI verde del sha de main antes del smoke (BLOCKING-1: una sola consulta fallaba en casi cada push). Requiere `permissions: actions: read`.
- **Admin de sesiones (5 ops, `users.manage`)**: `GET /api/admin/sessions` (paginado, join O4 a users, **sin `token`** en el select, status derivado `expiresAt > now`), `POST …/[id]/revoke` (404 = returning vacío; **D3: auto-revocación permitida**), `POST …/user/[userId]/revoke` (404 lookup previo, audit batch único), `GET/PUT /api/admin/session-settings` (TTL 1..1440, upsert `session_config`, audit `SESSION_CONFIG_UPDATED`). Revoke = DELETE de la fila → el callback `jwt` relee DB → siguiente request cae a login (sin tocar `auth.ts`). Audit: `SESSIONS_REVOKED`/`SESSION_CONFIG_UPDATED` en `lib/audit/helpers.ts`. UI `/admin/sessions` + nav condicional `users.manage`.
- **Swagger /api-docs (0 deps npm)**: `GET /api/docs` (`force-static`, CORS `*`, cache 1h) sirve el compose de `lib/api-docs/spec.ts`; `/api-docs` renderiza swagger-ui-dist@5 desde **CDN jsDelivr** con el spec embebido (`\u003c` anti `</script>`) y fallback visible al JSON. **CSP**: `cdn.jsdelivr.net` en `script-src` + `style-src` (`next.config.mjs`). `api-docs` en RESERVED_SLUGS y en `buildRobots` disallow.
- **Dashboard `/admin` (sin endpoint, D1)**: server component con `getDashboardMetrics()` (`lib/admin/dashboard-metrics.ts`): `countUsersByRole()` (groupBy + defaults) + `countActiveSessions()` + últimos 5 `listAuditLogs` + `getCurrentTermsVersion()` en paralelo, degradando a defaults si una query falla. Links de las cards condicionales a `users.manage`/`audit.view`/`marketing.settings` (sin vías muertas para EDITOR).
- **Dashboard privado `/dashboard` + `/admin/reports` (hoja de ruta 2026-12-28)**: `/dashboard` (RSC, sin endpoints) reemplaza el placeholder con datos propios del usuario — estado de cuenta, notificaciones sin leer, estado de T&C, accesos rápidos y sus últimos 5 eventos de auditoría (`actorId = session.user.id`), 4 queries en paralelo con `.catch` a defaults (nunca métricas inventadas). `/admin/reports` (guard `audit.view` — la data de auditoría no se expone a ADMIN) con4 BarCharts de recharts: actividad 30 días (ventana paginada con tope 1000 filas + aviso de truncamiento), eventos por categoría (taxonomía Fase 4), top 10 acciones y usuarios por estado. Agregación pura en `lib/admin/report-metrics.ts` (unit-testeable sin DB); un único client component `ReportBarChart` (`role="img"` + aria-label + empty state).
- **Splits `file_size` (D12/D13)**: `lib/audit/events-notifications.ts` (7 fns push/notifications; re-exports explícitos en `helpers.ts`, `import type AuditContext` sin ciclo) y `lib/auth/protected-routes-marketing.ts` (`marketingRouteProtection` con content+settings+galleries+public+translations; NOTIFICATIONS queda en base; `routeProtection = { ...marketing, ...base }` con `RouteKey` intacto — test `protected-routes-composition.test.ts`). Ambos archivos <500 líneas → gate `--file-size` limpio.

- `tests/`
  - `tests/unit/` — Jest (`.test.ts`)
  - `tests/api/` — Playwright API (`.spec.ts`)
  - `tests/e2e/` — Playwright E2E
- `drizzle/` — migraciones Drizzle
- `production_artifacts/` — artifacts de workflows
- `.opencode/` — agent team y comandos
- `.agents/` — workflows y patrones

### Multi-tenancy (Fase P + activación Q)

- **Alcance (D1)**: mecanismo mínimo + tabla `public.tenants` (slug unique, status, settings jsonb); sin RBAC por tenant, sin `user_tenants` — el RBAC por tenant y el wiring de consumidores con `withTenant` son **Fase R**.
- **Activación Q (2026-12-28)**: cookie `tenant_slug` **firmada** (`lib/tenant/cookie.ts` — HMAC-SHA256 con `NEXTAUTH_SECRET`, `timingSafeEqual`, fail-closed; sin bind de membresía porque D1 no tiene `user_tenants`: la cookie *selecciona* schema, no otorga roles), `resolveTenantSlug` ya **verifica la firma** (la crudeza de P quedó resuelta; cookie tampeada ⇒ `null` → siguiente nivel), endpoint `POST/DELETE /api/user/tenant/resolve` (solo `status='ACTIVE'` emite cookie; inexistente y SUSPENDED → mismo 404 anti-oráculo) y **CRUD admin** `GET/POST /api/admin/tenants` + `PATCH [id]` con capability `platform.tenants.manage` (solo SUPER_ADMIN, audit en toda mutación) + página `/admin/tenants` con banner degradado si falta la tabla. Slug `app_template` reservado en el registro (anti-drift test contra `TENANT_TEMPLATE_SLUG`). **Retrocompat D3 intacta**: sin cookie/header/subdominio/env → `null` → nadie llama `withTenant` → `lib/db/index.ts` byte-idéntico; la cookie cruda pre-firma es ahora inerte.
- **Template (D2)**: `lib/db/tenant-schema.ts` — factory `tenantSchema(slug)` declara las tablas tenant-domain calificadas por schema; `app_template` es el template de provisión y `db:generate` emite su DDL en `drizzle/0010_curly_namor.sql` (+ `CREATE TABLE "tenants"` público). **Anti-drift**: en toda migración que toque una tabla tenant-domain actualizar AMBOS `schema.ts` y `tenant-schema.ts` (test de paridad `tests/unit/tenant-schema.test.ts`).
- **Retrocompat (D3)**: `public` = tenant por defecto — sin tenant configurado `resolveTenantSlug` → `null` → `lib/db/index.ts` byte-igual; usuarios, sesiones, audit, marketing y todo el dominio público permanecen en `public` compartido (las tablas tenant-domain son las únicas que viven por schema).
- **Resolución (D4)**: orden header `x-tenant-slug` (gated) → subdominio → cookie `tenant_slug` → env `TENANT_DEFAULT_SLUG` → `null`; todo slug pasa por `sanitizeTenantSlug` (`^[a-z0-9_]{2,100}$`, anti path-injection) y `assertTenantExists` valida contra `public.tenants` (sin fila ⇒ `TenantNotFoundError` 404).
- **Regla de oro `SET LOCAL`-only**: `withTenant`/`withPublic` (en `lib/db/tenant.ts`) son los Únicos lugares donde se emite `SET search_path` en runtime, y siempre `SET LOCAL` **dentro de una transacción** — al COMMIT/ROLLBACK la conexión vuelve limpia al pool. **Prohibido** `SET search_path` global (contamina el pool compartido y rompería el aislamiento de todo el app). Verificado con PG local en `tests/unit/tenant-isolation.test.ts`: filas de A invisibles desde B/public/baseline, `SHOW search_path` vuelve al default tras COMMIT y ROLLBACK, concurrencia pool max 5 sin cruzar schemas.
- **Kill-switch `TENANT_ALLOW_HEADER`** (default **OFF**): el header `x-tenant-slug` solo se lee si vale `1`/`true` — secure by default; en prod multi-tenant NUNCA activarlo (un cliente no debe poder claimar otro tenant por header). Subdominio solo contra `NEXT_PUBLIC_TENANT_BASE_DOMAIN` configurado (o `<slug>.localhost[:puerto]` en dev).
- **Provision**: `npx tsx scripts/provision-tenant.ts <slug> [--dry-run]` — descubre el DDL template recorriendo `drizzle/meta/_journal.json` en orden idx (anti-drift sobre baches), filtra statements `"app_template"`, reemplaza slug y ejecuta en UNA transacción con `SET LOCAL search_path` sobre un `pg.Client` dedicado (idempotente por statement vía `to_regclass`/`pg_indexes`; fallo ⇒ ROLLBACK total, cero schema parcial). **No** crea la fila en `public.tenants` — desde la Fase Q esa fila la crea el CRUD admin (`POST /api/admin/tenants`); el flujo completo es: registrar en admin → provision → usuario hace `POST /api/user/tenant/resolve`. Slug `app_template`/malformado ⇒ exit 1.
- **Vars en `.env.example`**: `TENANT_DEFAULT_SLUG=` (vacío ⇒ `null` = single-tenant), `NEXT_PUBLIC_TENANT_BASE_DOMAIN=` (vacío ⇒ solo `<slug>.localhost` en dev), `TENANT_ALLOW_HEADER=0` (kill-switch, default OFF). Sin caché de tenants en P (YAGNI: cero callers dormantes; serverless multi-instancia haría inútil/inoconsistente un caché en memoria — el TTL, si hace falta, llega con el wiring de Q/R).
- **Estado**: migración `0010_curly_namor.sql` **aplicada en PG local** (`pnpm run db:migrate` + `pnpm run db:verify` ✅, 2026-11-01); **pendiente de apply en Neon** (convención: apply en deploy — sin la tabla, `GET /api/admin/tenants` responde 500 y la página muestra el banner degradado). **Fase Q activada 2026-12-28**: 5 endpoints (`resolve` POST/DELETE + tenants GET/POST/PATCH) documentados en `lib/api-docs/paths/tenants.ts`, UI `/admin/tenants`, E2E `admin-tenants.spec.ts`. **Fase R pendiente**: wiring de consumidores con `withTenant` en route handlers, RBAC por tenant (`user_tenants`) y `assertTenantExists` validando `status` (hoy un SUSPENDED pasaría si el slug llega por subdominio/env).

## Convenciones de Migraciones

- **Siempre usar `pnpm run db:generate` tras modificar `lib/db/schema.ts`** — nunca crear SQL a mano.
- Verificar orden cronológico en `drizzle/meta/_journal.json` después de cada `db:generate`.
- Si se requiere custom SQL (DO blocks, data migrations): ejecutar `db:generate` primero, luego agregar el SQL custom al archivo generado, y re-ejecutar `db:generate` para actualizar el snapshot.
- No editar `_journal.json` manualmente (salvo reparaciones de emergencia documentadas).
- Ejecutar migraciones: `pnpm run db:migrate` (requiere `DATABASE_URL`).

## Convenciones de Seguridad

- `auth.ts` — config Auth.js. `NEXTAUTH_SECRET` requerida en producción (fallback automático en dev). Sesión JWT long-lived (30 días) con la sesión DB como gate real: el callback `jwt` valida `sessions.token` y aplica sliding window con TTL configurable vía tabla `session_config` (fallback env `SESSION_ACCESS_TOKEN_TTL`, default 15 min).
- Guards en `lib/auth/admin-guard.ts`: `validateUser`, `validateAdmin`, `guardUser`, `guardAdmin`.
- Toda mutación sensible debe auditarse vía `lib/audit/helpers.ts` (audit_logs).
- Todo endpoint público requiere rate limit (`lib/rate-limit.ts`) + Cache-Control + security headers.
- `X-Frame-Options: SAMEORIGIN` (global, `next.config.mjs`) — decidido en Fase I (2026-10-31-preview-real) para el iframe same-origin del preview admin (`/preview/[id]`): el framing cross-origin sigue bloqueado (clickjacking externo intacto); la CSP no define `frame-ancestors` (XFO es el único control de framing) y ya incluye `frame-src 'self'`. Evolución pendiente: `frame-ancestors 'self'` + XFO por ruta.
- Todo endpoint admin requiere guard server-side + auditoría en mutaciones.
- `lib/auth/protected-routes.ts` documenta el guard y estados permitidos por endpoint (referencia, no middleware automático).

## Contratos API — Richardson Maturity Model (RMM)

Los contratos API se diseñan **contract first** (`@architect` los define en `technical-design.md` antes de implementar y se documentan en `lib/api-docs/spec.ts`). El nivel de madurez REST objetivo se declara **por grupo de API** en el technical design:

| Nivel | Descripción | Estado en este proyecto |
|-------|-------------|-------------------------|
| **L0** | Un solo endpoint, todo en un "swamp of POX" (XML/JSON sin estructura) | No aplica |
| **L1** | Recursos identificados por URLs | No aplica |
| **L2** (default) | Recursos + verbos HTTP correctos + códigos de estado + errores estructurados `{error: CODE}` | **Nivel actual de todo el API** (p. ej. `GET/POST/PATCH/DELETE /api/admin/users`, 401/403/404/409) |
| **L3** | L2 + hipermedia/HATEOAS (links de descubrimiento en respuestas) | No implementado; solo bajo justificación explícita |

**Regla:** L2 es el **mínimo obligatorio**. L3 (HATEOAS) solo cuando el cliente necesite **autodescubrimiento**: API pública para terceros, clientes genéricos que descubren recursos sin conocer el contrato, o evolución sin breaking changes. Sin esa necesidad, no implementar L3 (YAGNI) — el `@architect` lo declara en `technical-design.md` y el Quality Gate 2 lo verifica.

## Pruebas y Calidad

| Tipo | Ubicación | Comando |
|------|-----------|---------|
| Unit (Jest) | `tests/unit/` | `pnpm run test:unit` |
| API (Playwright) | `tests/api/` | `npx playwright test tests/api/` |
| E2E (Playwright) | `tests/e2e/` | `pnpm run test:e2e` |
| Lint | — | `pnpm run lint` |
| Typecheck | — | `npx tsc --noEmit` |
| Secrets | — | `pnpm run security:secrets` |
| SAST | — | `pnpm run security:sast` |
| Mutation (Stryker) | `stryker.conf.mjs` | `pnpm run test:mutation` (opt-in, ~30-60 min) |

Reglas:
- Todo cambio de código debe incluir unit tests (Jest) y API tests (Playwright) correspondientes.
- Todo endpoint nuevo debe tener al menos 1 test happy-path con SQL real contra la DB, además de los tests de guard (401/403).
- Todo feature que modifique UI debe incluir al menos 1 test E2E navegable.
- Todo endpoint nuevo debe documentarse en `lib/api-docs/spec.ts`.
- **Mutation testing (Stryker) en lógica pura de alto riesgo**: gate `mutation` (**warning**, opt-in vía `--mutation`; el harness lo **auto-añade cuando `risk_policy` = HIGH** y NO corre en `--all` por defecto por su costo). Scope escopado en `stryker.conf.mjs` a 6 archivos de `lib/` sin I/O (`role-utils`, `password`, `post-login`, `policy/risk-rules`, `rubric/score`, `marketing/sitemap-builder`), thresholds `high: 80 / low: 60`, `coverageAnalysis: "off"` (todos los tests por mutante). `jest.stryker.config.js` hereda la config raíz de Jest. Los 2 configs van en `harness-manifest.json` (`copy`) para propagarse a clonados; setup anti-regresión en `tests/unit/mutation-setup.test.ts`.

### Gates de Validación

`node scripts/validate-harness.js --all` ejecuta: typecheck, lint, unit tests, API tests, E2E, build, secrets, SAST, api integration, code review, audit deps, env vars. Flag adicional `--mutation` (Stryker, opt-in) y auto-trigger del gate `mutation` cuando el diff es de riesgo HIGH.

**Flags de eficiencia (Fase 3, 2026-12-27)** — todos **fail-closed**: sin el flag el comportamiento es idéntico al previo:

- `--resume` — reusa los gates cacheables del checkpoint (`.validation/checkpoint.json`, escrito tras **cada** gate de forma atómica) si el `stateHash` (hash del contenido de los archivos cambiados, sin `.validation/` ni `production_artifacts/`) no cambió desde la corrida previa. Un kill a mitad de `--all` no obliga a reiniciar.
- `--retry-failed` (implica `--resume`) — los gates de Playwright en FAIL re-ejecutan **solo los tests fallidos** vía `--last-failed`, guiados por el sidecar `.validation/last-run-{api,e2e}.json` sellado con el `stateHash`; sin sidecar fresco, con "did not run" o con drift del cmd → suite completa.
- `--impact auto` — acorta los gates según la matriz de impacto del diff (`lib/modules/harness/impact.js`, clasificador puro): shared-dep/riesgo HIGH/desconocido → completos; contrato API → +`api_tests`; UI → +`e2e_tests`+`build`; docs → solo core.
- Gate `api_tests` — precheck `scripts/db-latency.js`: DB degradada (avg > 300 ms) → suite saltada con warning; sin `DATABASE_URL` → se omite (la suite skipea SQL); con env pero inaccesible → falla.

`node scripts/triage:sentry` y `node scripts/features:feedback` (Fase 3.4) cierran el loop post-release: issues abiertos de Sentry y features released sin feedback.

El resultado se guarda en `.validation/status.json`. Si `status = "fail"`, **no se puede iniciar ningún workflow** hasta resolver.

### CI/CD y Deploy

Tres workflows en `.github/workflows/`:

| Workflow | Triggers | Qué hace |
|----------|----------|----------|
| `ci.yml` | `push`, `pull_request` | Gates harness (typecheck, lint, unit, secrets, SAST, migrations, snapshot, build) + **paso mutation** (Stryker) que corre SOLO si el diff `origin/main...HEAD` clasifica **HIGH** con `lib/policy/risk-rules` (mismo criterio que el auto-trigger del harness; bloqueante si el score cae bajo `low: 60`; el checkout usa `fetch-depth: 0` porque sin historia no existe merge-base y el diff fallaría en silencio → LOW) + **paso API tests** con SQL real tras Build. Secrets (`DATABASE_URL_PREVIEW`, `NEXTAUTH_SECRET_PREVIEW`) **solo a nivel de paso** — nunca llegan al Build. El paso se salta en PRs de forks (`head.repo.full_name != repository`) y con `::warning::` si faltan secrets. `NEXTAUTH_SECRET` a nivel job tiene fallback dummy (`ci-build-only-not-a-real-secret`) para que el Build de forks no falle. |
| `post-deploy.yml` | `push: main`, `workflow_dispatch` | **Poll estricto** por identidad de deploy: espera `/api/health` con `sha == github.sha` (backoff 5s→60s, timeout 600s, **sin fallback a solo-200** — regresión del incidente 2026-10-26). Requiere environment `production` con var `NEXT_PUBLIC_BASE_URL` + deploy en Vercel; sin la var → skip con `::warning::` (run verde). Paso smoke condicional a `hashFiles('scripts/smoke.mjs')` (script aún no portado). |
| `e2e-preview.yml` | solo `workflow_dispatch` (input `preview-url` o var `PREVIEW_URL` del environment `preview`) | Smoke E2E **no bloqueante** (`continue-on-error: true`) contra un preview deployment: suites públicas `marketing-public` + `public-sitemap`. Sin URL → skip con `::warning::`. |

- **Resolución del sha en `/api/health`**: `resolveDeploySha()` (`lib/health/deploy-sha.ts`) = `VERCEL_GIT_COMMIT_SHA || VERCEL_GIT_COMMIT_ID || null` — lo inyecta Vercel; en dev local es `null` (aditivo y retrocompatible en ambos payloads, healthy y unhealthy).
- **Seguridad de PRs**: ningún workflow usa `pull_request_target`; los forks nunca reciben secrets. `DATABASE_URL` solo a nivel de paso (convención: el Build nunca migra).
- **Gates `--api` y `--e2e` del harness (Fase L, D5)**: ahora **bloqueantes** — `severity: "error"` + `bash -c 'set -o pipefail; …'` + `timeout: 300_000`. Un test que corre y falla → exit real → gate `fail` → checklist se detiene; un test skipeado por ambiente (sin server/DATABASE_URL) → exit 0 → gate pasa. Los 11 specs E2E usan `test.skip(!(await serverUp()))` → 0 fallas sin server. CI jamás los invoca como gate (el paso de API tests de `ci.yml` sigue llamando `npx playwright test tests/api/` directo) → el flip no afecta CI. Anti-regresión: `tests/unit/harness-gates.test.ts`.
- Habilitar post-deploy/e2e-preview es opt-in por environment de GitHub; sin configurar, los runs quedan verdes con warning (comportamiento degradado = actual).

## Agent Team

Ver `AGENTS.md` para roles de agentes, workflows y quality gates. La asignación de modelos por agente está en `.opencode/agents/*.md`.

### Sistemas de Memoria (MCP)

| Sistema | Propósito | Prioridad |
|---------|-----------|-----------|
| **codebase-memory-mcp** | Grafo de código fuente (funciones, rutas, imports) | 1 (primero) |
| **Engram** | Memoria persistente de decisiones entre sesiones | 2 |
| **headroom** | Compresión de contexto para ahorrar tokens | 3 |
