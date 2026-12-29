# FEATURES — Registro de Cambios

## ✨ Reportes con filtros de fecha y drill-down — 2026-12-28

> status: released
> release: v0.2
> date: 2026-12-28
> change_id: 2026-12-28-reports-filters
> module: dashboard
> tags: [reports, ui, recharts, drill-down, e2e]

### Problema

`/admin/reports` (entregado en la hoja de ruta 1-3) era de solo lectura sin control: siempre mostraba los últimos 30 días y no había forma de ver **qué había detrás de cada barra**. StreetMove resuelve esto con filtros de fecha + dialogs de drill-down, pero sobre endpoints propios; el alcance del skeleton es **RSC sin endpoints nuevos**, así que había que resolverlo con `searchParams`.

### Solución Implementada

- **Filtros de fecha (server component, sin JS)** — `components/admin/reports/report-filters.tsx`: presets (Este mes / Mes pasado / Últimos 30 días / Este año) como **links GET** y un form GET con `from`/`to` (`<input type="date">`) + "Limpiar". Todo el cálculo de fechas es **UTC puro** (`parseDay`/`resolveWindow` de `lib/admin/report-metrics.ts`, sin `Intl` ni date-fns) para que el string `YYYY-MM-DD` signifique lo mismo en server y cliente.
- **Ventana robusta** — `resolveWindow(from, to, now, defaultDays)`: sin fechas → últimos30 días; rango válido → se respeta (`days` calculado para el zero-fill); **fechas malformadas o rango invertido → `invalid: true` + default** con un aviso visible en la página (nunca un 500 ni un rango inventado en silencio). `parseDay` valida mes/día antes de `Date.UTC` (que desborda sin quejarse: `2026-13-45` → 2027-02-14).
- **Drill-down** — `?detail=<kind>:<value>` con4 kinds (`day`, `category`, `action`, `status`): el RSC resuelve las filas (`resolveDetail`, con degradación a `null` ante cualquier basura o DB caída) y renderiza `ReportDetailDialog` (client) con el patrón de la Fase 2.1 (raíz `flex flex-col max-h-[85vh]` + wrapper con scroll). Al cerrar se limpia **solo** `detail` y se conserva el rango. Tope de100 filas con aviso explícito de truncamiento.
- **Barras clickeables** — `ReportBarChart` acepta `detailKind`/`detailQuery` y un `detailValue` **precomputado por el RSC** en cada datum (los valores no cruzan la frontera RSC como funciones): clic → `router.push(?detail=kind:value)` con `cursor="pointer"`. Los4 charts son drill-down: día, categoría, acción y estado de usuario.
- **Seguridad de la querystring**: `kind` fuera de los4, `value` fuera de la taxonomía o UUID malformado → `null` → sin diálogo y **200** (test explícito con `?detail=hack%3Aanything`).

### Archivos Modificados

- `lib/admin/report-metrics.ts` (+`parseDay`, `resolveWindow`, `shortDayLabel`, `ReportWindow`)
- `components/admin/reports/report-filters.tsx` (nuevo), `components/admin/reports/report-detail-dialog.tsx` (nuevo), `components/admin/reports/report-bar-chart.tsx` (+drill-down)
- `app/admin/reports/page.tsx` (searchParams, ventana, detalle, aviso de rango inválido)
- `tests/unit/report-metrics.test.ts` (+9), `tests/e2e/admin-reports.spec.ts` (+4)

### Tests

- **Unit (28 total, +9)**: `parseDay` (válido/inválido/desbordamiento), `resolveWindow` (default30, rango válido,1 día, malformado, invertido, futuro), `shortDayLabel`.
- **E2E (7 total, +4)**: preset → URL con `from/to` + "Limpiar"; fecha malformada → aviso + página renderiza; `?detail=status:ACTIVE` → diálogo con filas → cerrar limpia solo el detail; **clic en una barra** → navega al detalle (el `:` viaja como `%3A`); `?detail=hack%3Aanything` → 200 sin diálogo.
- **Gates**: `tsc --noEmit` 0 · `lint` 0 errors (230 base) · unit **1664 passed / 0 failed** · api+e2e **423 passed / 0 failed** · build · coverage 95.2% · 11 checks 0 warnings.

## ✨ Fix — 404 real restaurado (preview + contenidos), OTP sin skew de timezone y tests E2E madurados con DB real — 2026-12-28

> status: released
> release: v0.2
> date: 2026-12-28
> change_id: 2026-12-28-fix-preview-404
> module: infra
> tags: [fix, nextjs, seo, auth, e2e, preview, navigation]

### Problema

Al levantar una **DB local en Docker** (primera vez que las suites API/E2E corren con SQL real) salieron a la luz7 fallos —4 de ellos regresiones mías y3 preexistentes nunca ejecutados:

1. **Regresión de la Fase 2.2**: el boundary app/(public)/loading.tsx (borrado) hacía que Next streamee el shell ANTES de resolver la página → **todo `notFound()` bajo el grupo se convertía en soft-404 (HTTP 200 + noindex)**. Roto: el contrato de404 de `/preview/[id]` (technical-design §2.2, verificado con A/B: con boundary → 200, sin él → 404) y el404 de contenidos inexistente (SEO).
2. **Helper de OTP con skew de timezone**: `insertVerificationCode` pasaba un `Date` al driver de pg, que lo serializa **con offset local**; la columna `timestamp` (sin tz) **descarta el offset** y guarda la hora local → en America/Santiago (−3h) un TTL de 1h nacía ya expirado → `reset-password` respondía "código expirado" falso. Drizzle escribe UTC (por eso producción no lo tenía); el Pool crudo del test sí.
3. **`it(` de Jest dentro de un spec de Playwright** (`tenants/guard.spec.ts`) → `ReferenceError: it is not defined` al cargar el archivo.
4. **Selectores ambiguos** creados por mis propios cambios: el X con `aria-label="Cerrar"` colisionó con el botón de texto "Cerrar" (strict mode), `getByRole("heading", {name:"Notificaciones"})` matcheaba también "Notificaciones recientes", y el `getByRole("dialog")` no encuentra los `AlertDialog` (Radix usa `role="alertdialog"`).
5. **Tests medidos a media animación**: el X del dialog medía 31.05px durante el `zoom-in-95` (el assert exigía ≥32).
6. **Botones deshabilitados por diseño sin `BLOB_READ_WRITE_TOKEN`** (media/galleries) → `click()` esperaba90s hasta timeout.
7. **Test de navegación dependiente del nav del CMS**: el seed de `navLinks` no se veía en suite completa por la caché `unstable_cache` (300s) poblada por tests anteriores.

### Solución Implementada

- **Matriz medida, no supuesta** (patrón de StreetMove): `tests/e2e/nav-client.spec.ts` nuevo con **sonda de History API** (wrap de `history.pushState` sin tocar `fetch`). Resultado: **con boundary 5/6** (el404 roto) vs **sin boundary 6/6** → se **retira app/(public)/loading.tsx (borrado)**; se conserva el de `(app)` (sin `notFound` y con utilidad). Los4 tests de URL-commit usan solo links que existen siempre (header/forms) — sin depender del nav del CMS ni de su caché.
- **Preview movido fuera de `(public)`** → `app/preview/[id]/` + `app/preview/layout.tsx` reusando el chrome público extraído a `components/layout/public-shell.tsx` (mismo header/footer/GTM/JSON-LD que `(public)/layout`, que ahora es un wrapper delgado). El404 del guard queda **protegido estructuralmente**: aunque alguien re-agregue el boundary al grupo, el preview queda fuera de su alcance. URL sin cambios (`RESERVED_SLUGS`, proxy i18n y sitemap intactos).
- **`not-found.tsx` a raíz** (`app/not-found.tsx`): el404 localizado ahora aplica a TODAS las rutas (antes solo a `(public)`).
- **OTP fix**: `insertVerificationCode` serializa `expires_at` como **texto UTC** ("YYYY-MM-DD HH:MM:SS") — sin offset que perder. Documentado en el helper por qué el Pool crudo difiere de Drizzle.
- **Tests madurados**: `it(`→`test(`; selector del X por `[data-slot="dialog-close"]`; headings con `exact: true`; `role="alertdialog"`; espera de500ms antes de medir el X (animación); skip de BLOB en media/galleries (el botón está deshabilitado sin storage **por diseño**); nav-client sin seed de CMS.

### Archivos Modificados

- **Borrados**: app/(public)/loading.tsx (borrado) (regresión deliberada con datos), app/(public)/not-found.tsx (movido) (movido a raíz)
- **Movidos**: `app/preview/[id]/page.tsx` (antes en `(public)/preview/`) y `app/not-found.tsx` (antes en `(public)/`) — rutas destino; los orígenes ya no existen
- **Nuevos**: `app/preview/layout.tsx`, `components/layout/public-shell.tsx`, `tests/e2e/nav-client.spec.ts`
- **Editados**: `tests/api/auth/helpers.ts` (OTP en texto UTC), `tests/api/admin/tenants/guard.spec.ts` (`it`→`test`), `tests/e2e/{admin-users,admin-notifications,admin-dashboard,admin-rubrics,admin-media,admin-galleries}.spec.ts` (selectores/skips), `FEATURES.md` (5 rutas de preview actualizadas), `ARCHITECTURE.md`

### Tests

- **Nuevo E2E**: `nav-client.spec.ts` — 3 controles de URL-commit + **404 real** en `/no-existe-zzz` + slug reservado. La matriz con/sin boundary quedó documentada en el header del archivo.
- **Corrida completa con DB local**: api+e2e → **417 passed / 0 failed / 1 flaky** (settings-happy, pasó al reintento — preexistente) / 15 skipped (BLOB/ambiente).
- **Gates**: `tsc --noEmit` 0 · `lint` 0 errors · unit 1420+ · build · coverage · docs/features/artifacts/evidence ✅.

### Pendientes

- El flaky de `settings-happy.spec.ts` (preexistente, pasó al reintento) merece una revisión de hermeticidad del test.
- La frontera entre "URL-commit" y "404 real" queda cubierta por tests, pero si se vuelve a necesitar un boundary en `(public)`, hay que reevaluar la matriz (el test lo detectará: falla el404).

## ✨ Hoja de ruta 1-3 — Dashboard real + reportes, perfil en `/settings`, multi-tenancy activado — 2026-12-28

> status: released
> release: v0.2
> date: 2026-12-28
> change_id: 2026-12-28-roadmap-dashboard-profile-tenancy
> module: dashboard
> tags: [dashboard, reports, recharts, settings, profile, multi-tenancy, auth]

### Problema

Revisión del skeleton "para los siguientes proyectos" (2026-12-28) detectó3 huecos de arranque:

1. **`/dashboard` era un placeholder** (`<h1>Dashboard</h1>` + link "Salir") y `recharts@2.15.4` estaba instalado **sin ningún uso** — el primer pantallón de cualquier proyecto no existía y el admin no tenía ninguna vista analítica.
2. **`PUT /api/user/profile` existía y estaba documentado pero tenía 0 callers** — nombre y teléfono no se podían editar desde la UI (solo por API).
3. **Multi-tenancy dormido** (Fase P): `resolveTenantSlug` leía la cookie **cruda**, ningún route handler llamaba la resolución, no había registro de tenants (el provision creaba el schema pero la fila faltaba → 404) y faltaba la capability de administración.

### Solución Implementada

**1. Dashboard real + reportes con recharts**
- **`/dashboard`** (RSC, **cero endpoints nuevos**): estado de cuenta (email + badges rol/estado + link a editar perfil), notificaciones sin leer (`getUnreadCount`), estado de T&C (versión vigente + aceptación), accesos rápidos y los **últimos 5 eventos de auditoría propios** (`actorId = session.user.id`). 4 queries en paralelo con `.catch` a defaults → empty states honestos, nunca métricas inventadas.
- **`/admin/reports`** (nuevo, guard `audit.view` — la data de auditoría no se expone a ADMIN/EDITOR):4 BarCharts — **actividad por día** (30 días UTC con zero-fill; ventana paginada con tope de 1000 filas y **aviso explícito de truncamiento**, no finge exhaustividad), **eventos por categoría** (taxonomía de la Fase 4), **top 10 acciones** (desempate alfabético determinista) y **usuarios por estado** (los3 estados siempre presentes + aviso si supera el tope de 100).
- Agregación en **funciones puras** `lib/admin/report-metrics.ts` (unit-testeable sin DB, fechas UTC sin `Intl` → sin mismatch server/client) + un único client component `ReportBarChart` (`role="img"` + `aria-label` + empty state) — sin endpoints, sin api-docs, sin duplicar 4 charts idénticos.

**2. Edición de perfil en `/settings`**
- `components/settings/profile-form.tsx` consume el **endpoint existente** `PUT /api/user/profile`: nombre + apellidos (validación client-side con `updateProfileSchema` real: min 2, solo letras) y teléfono (opcional; **vacío = sin cambio** porque el schema no admite null). Errores Zod del server mapeados por campo, toast + `router.refresh()` en éxito.
- Sección **Perfil** nueva en `/settings`; `canEdit` apaga el form para TEMPORARY.
- **Fix de contrato**: `protected-routes.ts` declaraba `allowedStatuses: ['ACTIVE']` para ese PUT pero el route solo usa `guardUser` (permite TEMPORARY) → se alinea el **doc al código** (editar nombre propio es inofensivo y `/settings` ya renderiza para TEMPORARY), no se cambia el guard.
- Helper de tests `createUser` +`status?` opcional (aditivo).

**3. Multi-tenancy activado (Fase Q sobre el scaffold de la Fase P)**
- **Cookie firmada** `lib/tenant/cookie.ts`: HMAC-SHA256 con `NEXTAUTH_SECRET`, `timingSafeEqual`, fail-closed; **sin bind de membresía** porque D1 prohibió `user_tenants` — la cookie *selecciona* schema, no otorga roles (documentado; el bind llega con el RBAC por tenant de la Fase R).
- **`resolveTenantSlug` verifica la firma** (la crudeza documentada de P quedó resuelta): valor sin firmar/tampeado ⇒ `null` → siguiente nivel de precedencia.
- **`POST/DELETE /api/user/tenant/resolve`** (guard `guardUser`): solo `status='ACTIVE'` emite cookie; inexistente y SUSPENDED → **mismo 404** (anti-oráculo); slug malformado → 400 Zod.
- **CRUD admin** `GET/POST /api/admin/tenants` + `PATCH [id]` con capability nueva **`platform.tenants.manage`** (solo SUPER_ADMIN, audit en toda mutación, slug `app_template` reservado con test anti-drift) + página `/admin/tenants` con banner degradado si falta la tabla 0010. Sin `DELETE`: la baja operativa es `status=SUSPENDED` (borrar dejaría el schema Postgres huérfano).
- **Retrocompat D3 intacta**: sin cookie/header/subdominio/env → `resolveTenantSlug` → `null` → nadie llama `withTenant` → `lib/db/index.ts`, `schema.ts` y `drizzle/` **byte-idénticos**; cero migraciones nuevas (la 0010 ya existía). La cookie cruda pre-firma ahora es **inerte**.

### Archivos Modificados

- **Dashboard/reports**: `app/(app)/dashboard/page.tsx` (placeholder → real), `app/admin/reports/page.tsx` (nuevo), `components/admin/reports/report-bar-chart.tsx` (nuevo), `lib/admin/report-metrics.ts` (nuevo), `.gitignore` (`reports/` → `/reports/`: el patrón sin anclar ocultaba `app/admin/reports/` de `git status`; el output de Stryker en raíz sigue ignorado)
- **Perfil**: `components/settings/profile-form.tsx` (nuevo), `app/(app)/settings/page.tsx`, `lib/auth/protected-routes.ts` (doc PUT profile), `tests/api/admin/marketing/helpers.ts` (+`status?`)
- **Multi-tenancy**: `lib/tenant/cookie.ts`, `lib/validations/tenant.ts`, `lib/db/queries/tenant-queries.ts` (+CRUD), `lib/db/tenant.ts` (cookie verificada), `lib/auth/role-utils.ts` (+capability), `app/api/user/tenant/resolve/route.ts`, `app/api/admin/tenants/route.ts` + `app/api/admin/tenants/[id]/route.ts`, `app/admin/tenants/page.tsx`, `components/admin/tenants/tenants-table.tsx` + `components/admin/tenants/create-tenant-dialog.tsx`, `lib/api-docs/paths/tenants.ts` + `lib/api-docs/schemas/tenants.ts` (compose en `spec.ts`), `lib/auth/protected-routes.ts` (+5)
- **Nav**: `app/admin/layout.tsx` +2 links condicionales (**Reportes** con `audit.view`, **Tenants** con `platform.tenants.manage`)

### Tests

- **Nuevos unit**: `tests/unit/report-metrics.test.ts` (19), `tests/unit/settings-profile.test.tsx` (7), `tests/unit/tenant-cookie.test.ts` (14), `tests/unit/tenant-validations.test.ts` (10), `tests/unit/role-utils-tenant.test.ts` (6)
- **Actualizados**: `role-utils.test.ts` (matriz 10→11), `protected-routes-composition.test.ts` (44→49), `db/tenant-queries.test.ts` (+13 CRUD), `tenant-resolution.test.ts` (cookies firmadas)
- **API (skipean sin DATABASE_URL)**: `tests/api/user/profile.spec.ts` (401×2, happy SQL, 400 nameSchema, TEMPORARY→200), `tests/api/admin/tenants/{guard,tenants-happy}.spec.ts`
- **E2E (skipean sin DATABASE_URL)**: `tests/e2e/dashboard.spec.ts` (ya no es placeholder), `tests/e2e/admin-reports.spec.ts` (4 charts), `tests/e2e/settings.spec.ts` (+editar perfil → persiste en DB), `tests/e2e/admin-tenants.spec.ts`
- **Gates**: `tsc --noEmit` 0 · `lint` 0 errors (230 warnings de base) · unit **1592+ passed / 0 failed** · build · api+e2e · coverage · docs/features/artifacts/evidence ✅

### Pendientes / decisiones

- **0010 pendiente de apply en Neon**: sin la tabla, `GET /api/admin/tenants` → 500 (la página muestra el banner y los tests skipean) — verificar apply en deploy.
- **Fase R (multi-tenancy)**: wiring de consumidores con `withTenant` en route handlers, RBAC por tenant (`user_tenants`) + bind de membresía en la cookie, y `assertTenantExists` validando `status` (hoy un SUSPENDED pasaría si el slug llega por subdominio/env — el chequeo ACTIVE está solo en el resolve).
- Cookie host-only: si el flujo de selección cruza subdominios hay que añadir `domain`.
- Reportes sin filtros de fecha ni drill-down ( StreetMove los tiene con endpoints propios; acá el alcance fue RSC sin endpoints).

## ✨ Fase 3 (cross-repo) — Harness: `--resume`, `--impact`, `--retry-failed`, precheck de DB y Loop Engineering — 2026-12-27

> status: released
> release: v0.2
> date: 2026-12-27
> change_id: 2026-12-27-fase3-harness
> module: infra
> tags: [harness, resume, impact, retry, dev-tools, sentry, loop-engineering]

### Problema

Tercera tanda de la revisión cross-repo (fuente: **educ-ate** para el harness y **StreetMove** para Loop Engineering). Costos reales medidos en los clonados:

1. **Sin retoma**: un `--all` dura decenas de minutos y solo escribía `status.json` al final → un kill/timeout a mitad perdía TODO el progreso (incidente real en educ-ate: 60 min perdidos).
2. **Sin acotación por impacto**: tocar un solo archivo de UI corría la suite completa (~40 min en educ-ate; el clasificador por impacto lo bajó a ~5-10 min).
3. **Sin muestreo de reintentos**: tras un rojo, re-correr toda la suite de Playwright para validar un fix.
4. **Sin precheck de red**: la suite API contra una DB a RTT alto no completaba en su timeout → `fail` por causa ambiental (educ-ate midió ~150 ms sostenidos ISP→pooler de Neon, con picos de 1200-2200 ms).
5. **Sin loop de retroalimentación**: no había forma de listar issues de Sentry ni de pedir feedback de las features recién released.

### Solución Implementada

- **3.1 Checkpoint + `--resume`** — `lib/modules/harness/checkpoint.js`: tras **cada** gate se escribe el checkpoint en .validation/checkpoint.json (atómico: tmp + rename); `--resume` reusa los gates **cacheables** (`typecheck, lint, unit_tests, api_tests, e2e_tests, build, secrets, sast, audit_deps`) cuyo `stateHash` coincide (hash del **contenido** de los archivos cambiados, excluyendo `.validation/` y `production_artifacts/`). **Fail-closed**: sin flag / sin git / sin checkpoint / con código distinto → corrida completa idéntica a la previa. Escritura en **merge** (una corrida parcial `--api` no destruye el progreso de una completa) y evidencia honesta: los reusados quedan `cached: true` con su `completedAt` original.
- **3.2 `--impact auto`** — `impact.js` (clasificador **puro** paths→gates, sin IO) + `scope.js` (fuente única de `SHARED_DEPS`). Semántica: shared-dep / riesgo HIGH / path sin regla → **full** (con el motivo en `reasons`); contrato API → +`api_tests`; UI → +`e2e_tests`+`build`; docs/tests → solo core (`typecheck, lint, unit_tests` + checks baratos `features/docs/file_size`). Diff vacío → conservador full. `unionWithImpact` siempre suma, nunca quita (los flags explícitos ganan). `--impact <change_id>` soportado desde la Fase 4 (parser de change-map en `change-map.js`).
- **3.3 Endurecimiento de gates** —
  - `scripts/db-latency.js`: precheck de connect + 5×`select 1` en una conexión antes del gate `api_tests`. exit 0 sana (o **sin `DATABASE_URL`** → se omite y la suite skipea SQL como antes) · exit 3 degradada → **suite saltada con warning** (CI la corre como señal independiente) · exit 1 con la env puesta pero inaccesible → falla.
  - `retry.js` + `--retry-failed` (implica `--resume`): los gates de Playwright en FAIL previo re-ejecutan **solo los tests fallidos** vía `--last-failed` contra un sidecar sellado en .validation/ (last-run-api.json / last-run-e2e.json). Fail-closed en 6 condiciones (flag · gate Playwright · prev fail · sidecar con el `stateHash` vigente · 0 "did not run" · ≥1 fallido); cualquier duda → suite completa. El sidecar se sella tras cada corrida (un run killed no lo renueva) y la evidencia registra el cmd **ejecutado** (muestreado ≠ completo).
- **3.4 Loop Engineering** — `scripts/sentry-triage.js` (issues abiertos de Sentry → reporte markdown accionable con perfil sugerido por severidad; `--days/--limit/--json/--out`, exit 1 listando las env vars faltantes) y `scripts/feature-feedback.js` (features `released` sin `### Feedback` en `FEATURES.md` dentro de la ventana `--days`).
- **Higiene**: los checks locales de `validate.js` se extrajeron a `lib/modules/harness/checks/local.js` (incluye `getChangedFiles`, compartido por risk policy e impacto) para mantener el orquestador bajo el límite de **500 líneas** del gate `--file-size` (530 → 373).

Sin cambios de contratos API, sin DB, sin auth. Los módulos nuevos viven en `lib/modules/harness/` (copiados a clonados por la entrada recursiva del `harness-manifest.json`).

### Archivos Modificados

- **Nuevos**: `lib/modules/harness/{checkpoint,impact,scope,retry}.js`, `lib/modules/harness/checks/local.js`, `scripts/{db-latency,sentry-triage,feature-feedback}.js`
- **Editados**: `lib/modules/harness/validate.js` (flags `--resume`/`--retry-failed`/`--impact` + sesión de checkpoint + extracción de checks), `lib/modules/harness/gates.js` (precheck en el cmd de `api_tests`), `scripts/validate-harness.js` (docs de uso), `package.json` (+2 scripts: `triage:sentry`, `features:feedback`)
- **Tests nuevos**: `tests/unit/harness-checkpoint.test.ts` (15), `tests/unit/harness-impact.test.ts` (25), `tests/unit/harness-retry.test.ts` (18), `tests/unit/sentry-triage.test.ts` (40), `tests/unit/feature-feedback.test.ts` (30)

### Tests

- **Verificación en vivo**: `--typecheck --env-vars --resume` corrida 2 → "reusando … del checkpoint" y total **0.4 s** (vs ~30 s del typecheck real); `--impact auto` imprime el resumen de reasons y gates; `--file-size` vuelve a ✅ tras la extracción.
- **Gates**: `tsc --noEmit` 0 · `lint` 0 errors · unit **1520+ passed / 0 failed** · build ✅ · api+e2e ✅ · coverage/features/docs/migrations/snapshot/security/file-size/env-vars/audit-deps ✅.
- **Paridad anti-drift**: `harness-retry.test.ts` exige que la base de Playwright de `retry.js` esté **contenida** en el cmd real de `gates.js` (si cambia el cmd, el test falla en vez del runtime).

### Pendientes / decisiones

- **No portados** (evaluados y diferidos): partición de la suite API en proyectos `api-guard`/`api-db` + el emisor scoped-tests (el `--impact` ya logra la reducción del loop; el particionado añade complejidad de CI) y cadena de gates en background + locks de DB por gate (pertenecen a la coordinación multi-sesión). *(`--impact <change_id>` se portó después en la Fase 4.)*

## ✨ Fase 4 (cross-repo) — PII (Ley 21.719), dark mode, `--impact <change_id>` y auditoría enriquecida — 2026-12-27

> status: released
> release: v0.2
> date: 2026-12-27
> change_id: 2026-12-27-fase4-security-ux
> module: auth
> tags: [security, pii, dark-mode, ui, audit, harness, seo]

### Problema

Cuarta tanda de la revisión cross-repo (fuentes: **agent-platform** para PII, **StreetMove** para dark mode/auditoría, **educ-ate** para ownership):

1. **Sin protección de PII** (Ley 21.719): los mensajes de error con frecuencia embeben emails, RUT o tarjetas y salían crudos al log central.
2. **Sin dark mode**: `next-themes@^0.4.6` estaba instalado como **dependencia huérfana** (0 imports) y `globals.css` tenía la variante `dark` declarada pero **cero tokens `.dark`** → el modo oscuro era imposible.
3. **`--impact` solo soportaba `auto`**: el parser de `change-map.md` (paths owned) no estaba portado, así que `--impact <change_id>` degradaba a gates completos.
4. **Filtros de auditoría pobres**: solo `action/actorId/from/to` — no se podía preguntar "¿qué pasó en seguridad?" ni "¿qué le pasó a ESTE usuario?" (los filtros `category`/`targetUserId` de StreetMove no existían).

### Solución Implementada

- **PII (Ley 21.719)** — `lib/pii/mask.ts` (puro): `filterPII` con 5 patrones (EMAIL, RUT, CARD 13-16 dígitos, PHONE_CL, ACCOUNT con etiqueta) en **orden específico** (ACCOUNT antes que PHONE: `cuenta: 12345678901` contiene 8 dígitos que el teléfono matchearía primero), `maskPiiDeep` (recursivo, preserva forma, no muta) y `safeLogText` (coste cero sin PII). Aplicado en **`lib/api-handler.ts`** (log central de errores, antes de `console.error`; Sentry conserva el error crudo con su propio scrubbing). **Decisión documentada**: `audit_logs` NO se enmascara — el email del actor/target es negocio (el visor lo muestra) y la protección ahí es el guard `audit.view` (solo SUPER_ADMIN).
- **Dark mode** — bloque `.dark` completo de tokens en `globals.css` (26 variables, contraste AA sobre `#171717`), `components/layout/theme-provider.tsx` (next-themes: `attribute="class"`, `defaultTheme="system"`, `enableSystem`), `components/layout/theme-toggle.tsx` (Claro/Oscuro/Sistema con `aria-pressed` y gate `mounted` anti hydration-mismatch), montaje en el root layout con `suppressHydrationWarning` + `viewport.themeColor` por preferencia del SO, y sección **Apariencia** en `/settings`.
- **`--impact <change_id>`** — `lib/modules/harness/change-map.js` (parser puro portado de `release-ownership.js` de educ-ate: tokens entre backticks con extensión conocida o `/`+segmentos `[\w.-]`, expansión de `{a,b}`, strip de bloques fenced porque sus backticks impares desfasan el pairing) + wiring en `resolveImpactPaths` (change-map ilegible/vacío → warning + gates completos, fail-closed).
- **Auditoría enriquecida** — `lib/audit/audit-categories.ts` (taxonomía de 7 categorías derivada de los **31 action types reales** + rama genérica por `entity_name`), filtro `category` en el query builder (**OR** de actions específicas **OR** genérico+entidad; `other` = negación completa, nunca se pierde un registro) y filtro `targetUserId` (`entity_id = uuid` **OR** `metadata->>'targetUserId' = uuid`). UI: chips de categoría + input de usuario afectado, con **hrefs que preservan el resto de filtros** (antes un chip de acción perdía `from/to`). Contrato aditivo en `lib/api-docs/paths/admin-audit.ts` (RMM L2 intacto).
- **Cierre de deuda de proceso (2026-12-28)** — (a) `--impact auto` resolvía la base contra `origin/main` y este repo **no tiene remoto** → siempre degradaba a "diff vacío"; ahora `resolveBaseRef` usa la cadena `--risk-base-ref` → `origin/main` → `main` (el diff de `main...HEAD` vacío cae al staged/unstaged, que es el flujo real de trabajo local). (b) Los 4 `change_id` de esta sesión recibieron su directorio en `production_artifacts/` con `evidence-manifest.json` + `90-metrics.json` + `91-gate-results.json` (los gates `artifact_completeness`/`evidence_check` apuntaban todavía al entry del 2026-11-11).

Sin migraciones de DB. 1 endpoint modificado de forma **aditiva** (mismos verbos/códigos; solo se agregan query params opcionales).

### Archivos Modificados

- **Nuevos**: `lib/pii/mask.ts`, `lib/audit/audit-categories.ts`, `lib/modules/harness/change-map.js`, `components/layout/{theme-provider,theme-toggle}.tsx`
- **Editados**: `lib/api-handler.ts` (máscara en el log), `app/globals.css` (bloque `.dark`), `app/layout.tsx` (provider + themeColor), `app/(app)/settings/page.tsx` (sección Apariencia), `lib/validations/audit.ts` + `lib/db/queries/audit.ts` + `app/api/admin/audit/route.ts` + `components/admin/audit/audit-table.tsx` (filtros), `lib/api-docs/paths/admin-audit.ts`, `lib/modules/harness/validate.js` (`resolveImpactPaths` con change-map)
- **Tests nuevos**: `tests/unit/pii-mask.test.ts` (14), `tests/unit/audit-categories.test.ts` (8), `tests/unit/change-map.test.ts` (16), `tests/unit/theme-toggle.test.tsx` (4), `tests/unit/validations-audit.test.ts` (+4), `tests/api/admin/audit/audit-happy.spec.ts` (+1 SQL real), `tests/e2e/settings.spec.ts` (+1 tema)

### Tests

- **Unit**: 46 tests nuevos (PII, taxonomía, change-map, toggle) + 4 extendidos de schema de auditoría.
- **API (SQL real)**: `category=users` devuelve SOLO la categoría (incluye el CREATE user por la rama genérica), `category=other` devuelve solo lo que ninguna cubre, `targetUserId` encuentra por `entity_id`, y uuid/categoría malformados → 400.
- **E2E**: settings → Oscuro → `html.dark` presente → Claro → ausente → reload persiste.
- **Gates**: `tsc --noEmit` 0 · `lint` 0 errors · unit completo · build · api+e2e · coverage/features/docs/migrations/snapshot/security/file-size/env-vars/audit-deps.

### Pendientes / decisiones (Fase 4)

- **Diferidos por alcance** (decisión 2026-12-27: lote S/M sin DB): hash-chain tamper-evident en `audit_logs` (exige migración → `DATABASE_URL` para aplicar y verificar), endpoint `/metrics` Prometheus, framework de reportes (`recharts` sigue instalado sin usar), PWA instalable (convivencia con el SW de push), coordinación multi-sesión (locks de DB + worktrees + gates en background) y activación del multi-tenancy (Fase P dormida).
- **Validación pendiente**: los happy-path SQL y los E2E con DB/blob skipean en local (sin `DATABASE_URL`/`BLOB_READ_WRITE_TOKEN`) — corren en CI (~20 tests: forgot/reset, avatar, broadcast, filtro `category`, E2E de settings/notifications/dialog/reset).
- Opcional: detail-dialog de auditoría (StreetMove) — el skeleton conserva el metadata JSON colapsable inline.

## ✨ Fase 2 (cross-repo) — UX/UI rápida: diálogos, loading, versión, CSV, JSON-LD — 2026-12-26

> status: released
> release: v0.2
> date: 2026-12-26
> change_id: 2026-12-26-fase2-ux-quickwins
> module: dashboard
> tags: [ui, ux, a11y, seo, csv, i18n, nextjs]

### Problema

Segunda tanda de la revisión cross-repo (`@architect`): mejoras genéricas presentes en StreetMove/baches/educ-ate que el skeleton no tenía, seleccionadas por valor/esfuerzo (quick wins de UX y SEO):

1. **X de cierre de diálogos desaparecía al scrollear**: el botón es `absolute` dentro de `[data-slot="dialog-content"]`; en los diálogos con `overflow-y-auto` en la raíz subía con el contenido (inalcanzable en mobile). Además el target de toque era 16×16px y el `sr-only` decía "Close" en inglés en una app bilingüe. 2 de13 diálogos del skeleton tenían el scroll en la raíz (`rubric-form-dialog`, `section-editor`) y 4 no tenían tope de altura (Radix bloquea el scroll del `body` → contenido inalcanzable).
2. **Sin `loading.tsx` en los route groups**: la transición RSC de Next 16 no commitea `history.pushState` sin un Suspense boundary en el grupo (vercel/next.js #100436 / #98684 / #98305) → la URL no cambia al navegar.
3. **Sin versión visible del deploy**: no había forma de saber qué versión corre en un entorno.
4. **Sin exportación CSV**: los helpers `escapeCsvField`/`downloadCsv`/`buildCsv` existían en `lib/utils.ts` **sin ningún caller**.
5. **Cero JSON-LD**: grep `application/ld+json` = 0 (StreetMove lo usa en8 páginas).

### Solución Implementada

- **2.1 Diálogos**: primitiva `components/ui/dialog.tsx` → X con `top-2 right-2 p-2` (target **32×32px**, misma posición visual) y `aria-label` localizado vía `useLocale()` (clave nueva `common.close`: "Cerrar"/"Close", reemplaza el `sr-only "Close"`). Patrón **raíz sin scroll + wrapper interno** (`flex flex-col max-h-[85vh]` + `<div class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">`) aplicado a los 2 conversos y a 4 sin tope (`acceptances-dialog`, `terms-dialog`, `terms-acceptance-modal`, `contact-detail-dialog`).
- **2.2 Loading boundaries**: nuevos app/(public)/loading.tsx (borrado) y `app/(app)/loading.tsx` (spinner con `role="status"` + `aria-label` i18n `states.loading`). **⚠ Corrección 2026-12-28**: el boundary de `(public)` se **retiró** — convertía todo `notFound()` bajo el grupo en soft-404 (HTTP 200 + noindex: roto `/preview/[id]` y el 404 de contenidos inexistente) y la matriz de navegación con sonda de History (`tests/e2e/nav-client.spec.ts`) demostró que los URL-commits funcionan **sin** él en Next 16.4.5 (6/6 vs 5/6); se conserva el de `(app)` (sin notFound, con utilidad). Detalle completo en la entrada `2026-12-28-fix-preview-404`.
- **2.3 Versión**: `lib/constants/version.ts` — `APP_VERSION` **derivado de `package.json`** (fuente única, no puede divergir) + `BUILD_DATE` de release; badge `{APP_VERSION} · {BUILD_DATE}` en el footer público (`data-testid="app-version"`).
- **2.4 CSV**: helper `downloadCsvPaged()` en `lib/utils.ts` (recorre TODAS las páginas del listado filtrado con `limit=100` hasta cubrir el total, corte seguro ante página vacía) + botón reutilizable `components/admin/csv-export-button.tsx` (estados busy/error) cableado en **users**, **audit** y **contacts** (respeta los filtros activos de cada tabla).
- **2.6 JSON-LD**: `lib/marketing/json-ld.ts` (builders puros `buildWebSiteJsonLd`/`buildArticleJsonLd`/`buildProductJsonLd` + `escapeJsonLd` con `<` escapado anti `</script>`) + componente `components/marketing/json-ld.tsx`; wiring en el layout público (**WebSite**), `/blog/[slug]` (**Article**) y `/shop/[slug]` (**Product** — `offers` solo si hay `price` + `currency`: el skeleton no tiene moneda configurada y no se inventa `priceCurrency`).

Sin migraciones, sin endpoints nuevos, sin cambios de guards. RMM **L2** intacto.

### Archivos Modificados

- `components/ui/dialog.tsx`, `components/admin/{rubrics/rubric-form-dialog,marketing/section-editor,terms/acceptances-dialog,terms/terms-dialog,contacts/contact-detail-dialog}.tsx`, `components/auth/terms-acceptance-modal.tsx`
- app/(public)/loading.tsx (borrado) (nuevo), `app/(app)/loading.tsx` (nuevo)
- `lib/constants/version.ts` (nuevo), `components/layout/footer.tsx`
- `lib/utils.ts` (+`downloadCsvPaged`), `components/admin/csv-export-button.tsx` (nuevo), `components/admin/{users/users-table,audit/audit-table,contacts/contacts-table}.tsx`
- `lib/marketing/json-ld.ts` (nuevo), `components/marketing/json-ld.tsx` (nuevo), `app/(public)/layout.tsx`, `app/(public)/blog/[slug]/page.tsx`, `app/(public)/shop/[slug]/page.tsx`
- `lib/i18n/dictionaries/{es,en}.ts` (+`common.close`)

### Tests

- **Nuevos unit**: `tests/unit/dialog-close-anchor.test.tsx` (5: anclaje del X, raíz sin scroll, aria-label i18n + target ≥32px, **guard estático** que falla si algún `<DialogContent>` vuelve a poner `overflow-y-auto` en la raíz o `max-h` sin `flex flex-col`), `tests/unit/footer-version.test.tsx` (4), `tests/unit/marketing/json-ld.test.ts` (10: escape anti `</script>`, builders, offers condicionales), `tests/unit/csv-export.test.ts` (8: escape, buildCsv, paginación completa, BOM, corte anti-loop, propagación de errores).
- **Nuevos E2E**: `tests/e2e/public-sitemap.spec.ts` +2 tests (**badge de versión** y **JSON-LD WebSite parseable** — ejecutan sin `DATABASE_URL` gracias al fallback Fase 1.3) y `tests/e2e/admin-rubrics.spec.ts` +1 test (X con `aria-label="Cerrar"`, target ≥32×32 medido en navegador, hijo directo del content, cierre real).

- **2.8 Nav admin responsive**: el `<nav>` del back-office no tenía `flex-wrap` (11+ links en una fila → desbordamiento en viewport móvil, medido ~1100px vs 390px). Fix: `flex-wrap` en el header y en el nav (los links pasan a varias filas); E2E con viewport 390×844 que aserta `scrollWidth <= innerWidth` (sin scroll horizontal) y que los links siguen visibles.

**2.5 — `/settings` mínima + avatar de perfil** (decisión de producto 2026-12-27: crear el área de cuenta):

- **Endpoint** `POST/DELETE /api/user/avatar` (guard `guardUser`, TEMPORARY+ACTIVE): multipart → validación `avatarUploadSchema` (JPG/PNG/WebP, ≤100KB — el archivo llega **ya comprimido** del client) → `blobPut` en `avatars/{userId}/{uuid}.{ext}` (pathname server-side, sin path traversal) → `updateUserAvatar` → **rollback del blob si falla el UPDATE** → borrado fire-and-forget del avatar anterior → audit `AVATAR_UPLOADED`/`AVATAR_DELETED`. DELETE idempotente. 503 sin `BLOB_READ_WRITE_TOKEN` (degradado, patrón media).
- **Compresión client-side** `lib/avatar-compression.ts`: canvas → JPEG ≤150×150 con cover centrado, calidad 0.8 → fallback 0.6 si >30KB (sin sharp, sin deps nativas).
- **UI**: `app/(app)/settings/page.tsx` (foto + cuenta de solo lectura — el email es inmutable) + `components/settings/avatar-editor.tsx` (preview, subir, eliminar con AlertDialog) + `components/ui/user-avatar.tsx` (imagen o fallback de iniciales) + link "Configuración" en el header del área privada.
- **Contrato aditivo**: `GET /api/user/profile` ahora incluye `avatarUrl` (documentado en `UserProfile`).
- **Tests**: unit `avatar-validations.test.ts` (5: allowlist, tamaño, vacío, límite exacto) · API `tests/api/user/avatar.spec.ts` (401×2, 503 sin storage, 400 MIME + happy SQL con token) · E2E `tests/e2e/settings.spec.ts` (navegación a /settings + upload end-to-end con token).

**2.7 — Back-office de notificaciones** (broadcast + 1:1 + borrado + categorías):

- **3 endpoints** (guard `notifications.manage` = SUPER_ADMIN|ADMIN, audit en toda mutación):
  - `POST /api/admin/notifications/broadcast` — 3 modos: `targetUserIds` / `targetEmails` (1..100) → **inbox-first** (filas en `notifications`) + push a esas personas; `scope: "subscribers"` → **solo push** a todas las suscripciones activas (sin insertar N filas de golpe). Guardia clave: si **ningún** email coincide con un usuario → 400 (un email tipeado jamás se convierte en broadcast masivo). Audita `PUSH_BROADCAST_SENT`.
  - `GET /api/admin/notifications/recent` — listado cross-user (join aditivo con `users` para email/nombre, sin migración), excluye soft-deleted. Solo lectura.
  - `DELETE /api/admin/notifications/[id]` — retracto admin (hard delete) + audit `NOTIFICATION_DELETED` con los valores viejos; 404 si no existe.
- **Queries nuevas**: `listNotificationsAdmin` (con `AdminNotificationRow`), `getNotificationById`, `deleteNotificationAdmin` y `getUsersByEmails` (una sola query con `inArray`).
- **UI**: `app/admin/notifications/page.tsx` (guard + fetch inicial + degradado sin tabla) + `broadcast-form.tsx` (título/mensaje/categoría/prioridad/modo) + `recent-list.tsx` (refresco manual + borrado con confirmación) + link condicional "Notificaciones" en el nav del back-office (patrón D11).
- **Tests**: unit `notifications-broadcast.test.ts` (7: modos, refine, normalización de email, enums, límites) · API `tests/api/admin/notifications/broadcast.spec.ts` (401×3, 403 USER, 400×2, 404, happy SQL: broadcast→fila→recent→delete+audit) · E2E `tests/e2e/admin-notifications.spec.ts` (nav + flujo enviar→listar→eliminar con SQL final).

**Estado Fase 2: 8/8 completados.** Sin migraciones de DB; 5 endpoints nuevos (avatar ×2 + notificaciones ×3); RMM **L2** intacto (recursos + verbos + códigos + errores estructurados, sin rutas nuevas ambiguas).

## ✨ Seguridad Fase 0 + bugs latentes Fase 1 — 2026-12-26

> status: released
> release: v0.2
> date: 2026-12-26
> change_id: 2026-12-26-security-fase0-fase1
> module: auth
> tags: [security, auth, api, ui, blob, email, rate-limit]

### Problema

Revisión cross-repo (`@architect`, comparativa StreetMove / baches / educ-ate / padel-evaluation / ComprasA2A / agent-platform contra el skeleton) que encontró **4 fallos de seguridad verificados en el código del skeleton** y **3 bugs latentes**:

1. **Account takeover en forgot/reset-password**: `POST /api/auth/forgot-password` y `/reset-password` aceptaban `{email, newPassword, confirmPassword}` y ejecutaban `updateUserPassword()` **sin validar ningún OTP** — con solo el email de una víctima se cambiaba su contraseña (rate limit 5/min por IP no lo impide en un ataque dirigido). El flujo UI mostraba un código, pero `verify-reset-code` solo hacía pre-check sin dejar estado server-side: el POST directo a `reset-password` lo bypaseaba. Contrato corregido en `baches`.
2. **Brute-force ilimitado en el callback de credenciales**: `app/api/auth/[...nextauth]/route.ts` era `{GET,POST} = handlers` crudo → un atacante pegaba directo a `/api/auth/callback/credentials` evitando el preflight `/signin` (donde viven rate-limit y `failedAttempts→LOCKED`).
3. **`apiHandler` ignoraba `error.status`**: devolvía 500 para todo, pese a que `lib/db/tenant.ts` exporta `TenantNotFoundError` (`status = 404`).
4. **Email silencioso en producción**: si Resend respondía *"domain is not verified"*, `sendVerificationEmail` devolvía `{success: true}` → registro/verificación colgados sin código y sin error visible. Sin alternativa de envío para proyectos sin dominio verificado.
5. **500 en `/` y `/login` con navLinks en el CMS** (bug latente): `Drawer.Content` de vaul ejecuta `document.body` en render → revienta en SSR. Solo lo salvaba que el seed trae `navLinks: []` (educ-ate lo sufrió en dev **y** prod).
6. **Todo upload falla con store Blob privado** (bug latente): el cliente no envía `x-vercel-blob-access` y la API v12 asume `public` → 400 `Cannot use public access on a private store`.
7. **Caida de Neon = 500 en todo el sitio público** (bug latente): `getCachedPage`/`getCachedNavigation`/`getCachedPosts`/`getCachedProducts` propagaban la excepción; el fallback solo se activaba si la página era `null`, no si lanzaba.

### Solución Implementada

**Fase 0 — seguridad (contratos de `baches`, port con preservación del patrón del skeleton):**

- **0.1 Anti account-takeover**: `forgotPasswordSchema` ahora es `{email}` **`.strict()`** (rechaza `newPassword`); el route `forgot-password` solo genera y envía el código (cero mutación). `resetPasswordSchema` pasa a `{email, code, newPassword, confirmPassword}` y el route `reset-password` **valida el OTP contra `email_verifications` ANTES de hashear**, lo consume (uso único), revierte a `TEMPORARY`, borra sesiones y audita (`auditResetPassword`). `verify-reset-code` dejó de borrar el código en éxito (era un pre-check que dejaba al flujo legítimo sin código). UI: form de forgot queda email-only → redirect a `/reset-password?email=…`; el paso 2 del form envía `code`.
- **0.2 Rate limit en el callback**: wrapper `POST` en `[...nextauth]/route.ts` que aplica `checkAuthRateLimit(request, "credentials")` (bucket nuevo, límite 10) **solo** a `/callback/credentials`; el resto de subrutas Auth.js delega sin límite para no romper flujos.
- **0.3 `apiHandler`** respeta `error.status` cuando es 4xx/5xx válido; sin status sigue devolviendo 500 genérico (sin fuga de mensajes internos).
- **0.4 Transporte de email**: `resolveEmailTransport()` puro con prioridad **smtp → resend → log** (+`nodemailer@^8`, compatible con el peer range de `@auth/core`), fallo **honesto** en producción (nunca más `success:true` silencioso) y `SMTP_*`/`EMAIL_FROM` documentados vacíos en `.env.example`.

**Fase 1 — bugs latentes (patrones de `educ-ate` y `padel-evaluation`):**

- **1.1 Header SSR-safe**: gate `mounted` (`useSyncExternalStore` con server-snapshot `false`) alrededor de `Drawer.Content` — Root/Trigger siguen viajando en el HTML del servidor; el panel solo monta tras hidratar.
- **1.2 Blob auto-detect**: header `x-vercel-blob-access` con memo `public → private` — si el 400 es inequívoco (`private store`) se corrige y reintenta una vez; el modo queda recordado por proceso.
- **1.3 Fallback de DB en páginas públicas**: home → hero estático; listados (blog/shop) → empty state; detalle `[slug]`/`blog/[slug]`/`shop/[slug]` → `notFound()` (404, no 500); layout público → `DEFAULT_NAVIGATION`. `getPublicDomainSettings()` ya nunca lanzaba (Fase E).

Sin migraciones de DB, sin nuevos endpoints y sin cambios de guards/RBAC. Contratos **RMM L2** intactos: solo cambió el *shape* de los bodies de `forgot-password`/`reset-password` (documentado en `lib/api-docs/spec.ts`).

### Archivos Modificados

- `lib/auth/schemas.ts` (`forgotPasswordSchema` strict email-only, `resetPasswordSchema` con `code`)
- `app/api/auth/forgot-password/route.ts` (email-only, sin mutación), `app/api/auth/reset-password/route.ts` (OTP autoritativo + consumo + audit), `app/api/auth/verify-reset-code/route.ts` (pre-check sin consumo), `app/api/auth/[...nextauth]/route.ts` (wrapper rate limit)
- `lib/rate-limit.ts` (bucket `credentials: 10`), `lib/api-handler.ts` (`error.status`), `lib/email/send-verification.ts` (transporte smtp/resend/log)
- `components/auth/forgot-password-form.tsx` (email-only), `components/auth/reset-password-form.tsx` (envía `code`), `components/layout/header.tsx` (gate SSR del drawer)
- `lib/blob/client.ts` (`x-vercel-blob-access` + auto-detect)
- `app/(public)/layout.tsx`, `app/(public)/page.tsx`, `app/(public)/[slug]/page.tsx`, `app/(public)/blog/page.tsx`, `app/(public)/blog/[slug]/page.tsx`, `app/(public)/shop/page.tsx`, `app/(public)/shop/[slug]/page.tsx` (fallbacks)
- `app/(public)/forgot-password/page.tsx` (doc), `lib/i18n/dictionaries/es.ts` + `en.ts` (copy del flujo forgot)
- `lib/api-docs/spec.ts` (contratos forgot/verify-reset/reset + schemas)
- `package.json`/`pnpm-lock.yaml` (+`nodemailer`, +`@types/nodemailer`), `.env.example` (`SMTP_*`, `EMAIL_FROM`)
- Tests helpers: `tests/api/auth/helpers.ts` (`insertVerificationCode`/`cleanupVerifications`), `tests/api/admin/marketing/helpers.ts` (IP única por `signIn`), `tests/e2e/auth-login.spec.ts` + `tests/e2e/change-password.spec.ts` (IP única de spec)

### Tests

- **Nuevos unit**: `tests/unit/auth/forgot-reset-schemas.test.ts` (10), `tests/unit/api-handler.test.ts` (4), `tests/unit/email-transport.test.ts` (9), `tests/unit/header-ssr.test.tsx` (4 — reproduce el `ReferenceError: document is not defined` sin el fix), `tests/unit/public-db-fallback.test.tsx` (4), bloque auto-detect en `tests/unit/blob-client.test.ts` (+4).
- **Nuevos API**: `tests/api/auth/reset-password-guard.spec.ts` (guard: forgot strict 400, reset sin code 400, code inválido 400, anti-enumeración 200), `tests/api/auth/callback-rate-limit.spec.ts` (429 al 11º intento directo, bucket por IP, subrutas Auth.js sin límite); reescritos `forgot-password-happy.spec.ts` y `reset-password-happy.spec.ts` al contrato nuevo (OTP real en DB, password intacta en forgot, consumo único en reset).
- **Nuevo E2E**: `tests/e2e/auth-reset-password.spec.ts` — flujo navegable forgot (solo email) → verify → reset → `/login` + aserciones SQL (TEMPORARY, hash nuevo, OTP consumido).
- **Gates**: `tsc --noEmit` 0 · `lint` 0 errors · unit **1381 passed / 0 failed / 12 skipped**.

### Variables de Entorno

- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` — **opcionales** (vacíos por defecto = se usa Resend como hasta ahora). Si los tres primeros están completos, SMTP tiene prioridad en producción.

### Notas de dependencias

- **`nodemailer@^10.6.11`** (nueva dep runtime): se eligió 10.x porque los 3 advisories **high** de nodemailer quedan parcheados recién en `>=10.0.6` (con 8.x el gate `audit_deps` habría sumado 3 high). Con 10.x el delta de auditoría vs HEAD es **exactamente 0** (8 high + 1 critical + 35 moderate, todos preexistentes vía `cross-spawn`/`domutils`/`parse5`/`ws`/`minimatch`/`dompurify` — deuda ajena a este cambio; el gate `audit_deps` ya fallaba en HEAD).
- **Peer warning conocido e inerte**: `@auth/core`/`next-auth` declaran `nodemailer@"^7.0.7 || ^8.0.5"`. El warning de pnpm es solo de resolución; Auth.js usa nodemailer **únicamente** en el provider `Email` (este proyecto usa `Credentials`) → el código nunca lo importa desde Auth.js.
- Los call-sites de `sendVerificationEmail` toleran `success:false` (`resend-code` lo loguea y mantiene el 200 genérico anti-enumeración; `forgot-password` lo ignora con el mismo 200 genérico) — el cambio de semántica no altera respuestas.

## ✨ Migración Zod v3 → v4 (cierre del único CVE high restante) — 2026-11-11

> status: released
> release: v0.2
> date: 2026-11-11
> change_id: 2026-11-11-zod-v4-migration
> module: infra
> tags: [deps, security, migration, api, zod]

### Problema

El único `high` restante del audit era **CVE-2023-54404** (GHSA-mrhx-c7xc-m3w5, zod < 4.6.6, DoS con colecciones oversized), waived vía `pnpm.auditConfig.ignoreCves` en `package.json` desde el lote de CVEs del 2026-11-08. El parche solo existe en zod v4 ⇒ exige migración con breaking changes. El proyecto estaba en `zod: 3.25.76` (API v3) con 82 archivos importando `"zod"` y 0 imports de `zod/v4`.

### Solución Implementada

- **Fase A (dual-compat)**: codemod `error.errors` → `error.issues` en **89 accesos / 60 archivos** (58 route handlers + 2 componentes admin). En v4 `ZodError.errors` fue eliminado (retorna `undefined` silencioso); `.issues` es el campo canónico en v3 y v4 → el rename es unificado sin cambio de comportamiento.
- **Fase B**: `package.json` → `"zod": "4.6.7"` (pin exacto) + **eliminación del bloque `pnpm.auditConfig.ignoreCves`**; lockfile regenerado (0 referencias a zod@3, dedupe a 4.6.7); comentario del waiver actualizado en `lib/modules/harness/gates.js`; test del waiver en `tests/unit/harness-gates.test.ts` reemplazado por **guard invertido** (aserta que el waiver NO está declarado, con `?? []` para evitar el pitfall de `expect(undefined).not.toContain`).
- **Deprecados**: 18×`z.uuid()` + 1×`z.iso.datetime()` migrados. **4 intactos por decisión O4** (3×`.email()` + 1×`.url()`): van encadenados con `.trim()`/`.toLowerCase()`/`.max()`/`.refine()` — sanitización load-bearing en auth/marketing; un `z.email()` top-level la rompería. Siguen funcionando verificados en 4.6.7 → deuda conocida.
- **O6 (hallazgo sistémico del bump)**: v4 cambió `.partial()` — ahora **inyecta los `.default()` de keys ausentes** (v3 los anulaba) → los 5 PATCH de marketing escribirían defaults no pedidos (despublicar páginas con `status:"draft"`, borrar `navLinks/footerLinks` en settings) vía Drizzle `.set({...data})`. **Resolución**: helper `partialUpdate()` en `lib/marketing/schemas/entities.ts` que quita `ZodDefault` del shape antes de `.partial()` — los 5 `*UpdateSchema` (page/post/product/category/settings) lo usan como único punto de verdad; el handler settings consume el nuevo `settingsUpdateSchema`.
- **Sin cambios de contrato**: RMM **L2** intacto (cero rutas/verbos/estatus nuevos); `lib/api-docs/spec.ts` sin tocar (`details` no estaba documentado ni consumido); sin DB, sin env vars, sin endpoints nuevos, sin tocar guards/auth.

### Archivos Modificados

- `package.json` (zod 4.6.7 + −`pnpm.auditConfig`), `pnpm-lock.yaml`
- 60 archivos con rename `error.errors`→`error.issues` (58 en `app/api/**`, 2 en `components/admin/**`)
- `lib/marketing/schemas/entities.ts` (helper `partialUpdate` + 5 `*UpdateSchema` + `settingsUpdateSchema` + 19 deprecados)
- `app/api/admin/marketing/settings/route.ts` (consume `settingsUpdateSchema`)
- `lib/modules/harness/gates.js` (comentario waiver), `tests/unit/harness-gates.test.ts` (guard invertido)
- `tests/unit/i18n/translations-schema.test.ts` (bloque D1: `value` obligatoria)
- Nuevos: `tests/unit/zod-v4-regression-guard.test.ts`, `tests/unit/zod-error-contract.test.ts`, `tests/api/contract/validation-error-shape.spec.ts`

### Tests

- **Nuevos**: `zod-v4-regression-guard.test.ts` (guard anti-regresión — falla si reaparece `error.errors` en el repo), `zod-error-contract.test.ts` (25 tests del contrato shape de `ZodError.issues`), `tests/api/contract/validation-error-shape.spec.ts` (shape del 400 en 3 orígenes; auto-skip sin server/`DATABASE_URL`), bloque O6 en `marketing/schemas.test.ts` (PATCH no inyecta defaults / CREATE sí), guard waiver invertido.
- **Verificación**: `tsc --noEmit` 0 · `lint` 0 errors · unit **1342✅ / 0❌ / 12 skipped** (skipped = suites condicionales a `DATABASE_URL`, preexistentes) · `pnpm audit --audit-level=high` → **exit 0 sin high** (el único high era este CVE) · greps: `error.errors`=0, `ignoreCves`=0, `zod@3`=0.
- La sesión paralela `/fix-problems` (`2026-11-11-fix-zodv4-port`) aportó integrados los contract tests de i18n/user/galleries; la colisión de escritura en O6 se resolvió unificando al patrón `partialUpdate()` (technical-design §14).

### Pendientes

- 4 métodos deprecated intactos (3×`.email()`, 1×`.url()`) — migración a `z.email()`/`z.url()` con re-encadenado de sanitización, como deuda follow-up (no bloquea: funcionan en 4.6.7).


## ✨ Harness: mutation testing (Stryker) para lógica pura de alto riesgo — 2026-11-09

> status: released
> release: v0.2
> date: 2026-11-09
> change_id: 2026-11-09-mutation-testing
> module: infra
> tags: [harness, tests, mutation, stryker, infra]

### Problema

El skeleton solo tenía **restos dormidos** de mutation testing heredados de StreetMove: `.stryker-tmp/` en `.gitignore` y un bloque "auto-trigger when HIGH-risk" en `lib/modules/harness/validate.js` que buscaba un gate `mutation` inexistente (`gates.js` decía "sin mutation") — además el bloque corría **después** del loop de ejecución, así que ni siquiera en StreetMove corría el gate que empujaba. Sin deps, sin configs, sin script: cero capacidad real de mutation testing, mientras la lógica pura de mayor riesgo (RBAC, passwords, reglas de riesgo, motor de rúbricas) solo tenía cobertura de líneas.

### Solución Implementada

- **Deps**: `@stryker-mutator/core` + `@stryker-mutator/jest-runner` `^10.1.1` (devDeps, mismas versiones que StreetMove) + script `test:mutation`.
- **`stryker.conf.mjs`**: scope a **6 archivos de lógica pura de alto riesgo** — `lib/auth/role-utils.ts` (matriz RBAC), `lib/auth/password.ts`, `lib/auth/post-login.ts` (decisión post-login), `lib/policy/risk-rules.js` (riesgo del harness), `lib/rubric/score.ts` (matemática de negocio), `lib/marketing/sitemap-builder.ts` (SEO) — thresholds `high: 80 / low: 60`, `coverageAnalysis: "off"`, concurrencia 2, ~30-60 min por run.
- **`jest.stryker.config.js`**: hereda `jest.config.js` (ts-jest, moduleNameMapper, resolver/transform ESM de @react-pdf) y apaga coverage + sube `testTimeout`.
- **Gate `mutation`** en `gates.js`: severity **warning** (no bloqueante), timeout 1h, flag `--mutation`. **Opt-in**: `parseArgs` lo excluye de `--all` (un `--all` con Stryker costaría +1h); el **auto-trigger** ahora corre **antes** del loop de ejecución cuando `risk_policy` = HIGH (fix del bloque muerto heredado: estaba después del loop → nunca ejecutaba y ensuciaba la evidencia con un fantasma en `gatesRun`).
- **Propagación a nuevos proyectos**: `stryker.conf.mjs` y `jest.stryker.config.js` en `harness-manifest.json` (`copy`) → viajan en todo clon/merge desde el template.
- **CI (2026-11-09)**: paso **"Mutation testing (HIGH-risk diffs)"** en `ci.yml` — clasifica el diff `origin/main...HEAD` con las mismas reglas `lib/policy/risk-rules` y corre `pnpm run test:mutation` **solo si es HIGH** (bloqueante si score < `low: 60`; el resto de runs lo omiten en ~0s). Requiere `fetch-depth: 0` en el checkout (sin historia, `origin/main...HEAD` falla en silencio → LOW siempre). En local el gate `--mutation` sigue siendo warning + opt-in; **en CI un diff HIGH exige el piso de calidad**.
- **Anti-regresión**: `tests/unit/mutation-setup.test.ts` (9 tests: gate warning+timeout+flag, configs, scope solo `lib/` con archivos existentes, deps, script, gitignore, manifest).

### Archivos Modificados

- Nuevos: `stryker.conf.mjs`, `jest.stryker.config.js`, `tests/unit/mutation-setup.test.ts`
- Editados: `package.json` (+deps, +`test:mutation`), `lib/modules/harness/gates.js` (gate + flag), `lib/modules/harness/validate.js` (exclusión en `--all`, cálculo de riesgo antes del loop, auto-trigger real, borrado del bloque muerto), `harness-manifest.json` (+2 en `copy`), `ARCHITECTURE.md`, `scripts/validate-harness.js` (doc del flag)

### Tests

- Unit: `tests/unit/mutation-setup.test.ts` (9: gate warning+timeout+flag+pipefail, configs, scope solo `lib/`, deps, script, gitignore, manifest) + `tests/unit/policy-risk-rules.test.ts` (**44**: cada grupo de patrón HIGH/MEDIUM, LOW default, normalización, agregación de getMaxRisk — escrito para el 0% inicial de risk-rules) + `tests/unit/auth/password-edges.test.ts` (8: ancla `^`, string del log, guards del loop con `randomBytes` mockeado — `jest.mock` con factory porque los exports de crypto en Node 22 son non-configurable).
- Verificación: `tsc --noEmit` 0 · eslint limpio · batería de harness 51/51 · `--risk-policy` smoke PASS.

### Calibración real (2026-11-09, Stryker v10.1.1)

| Run | Score global | Nota |
|-----|-------------|------|
| 1º (setup recién portado) | **75.10%** | `risk-rules.js` = **0%** (cero tests), `password.ts` 68.18% |
| 2º (+ tests dirigidos) | **93.68%** | risk-rules 0→88.10%, password 68→90.91% |
| 3º (+ triplet/csv-bulk) | **95.26%** | **password 100%**, role-utils 100%, score 100%, post-login 94.59%, sitemap 91.38%, risk-rules 88.10% — 240 killed / 1 timeout / 12 survived / 0 errors, 1m43s |
| 4º (edges risk/sitemap + CI) | **98.41%** | **sitemap-builder 100%**, **risk-rules 95.24%** (export de `normalizePath` + anclas `$`), password/role-utils/score 100% — 248 killed / 4 sobrevivientes no-observables / 1 error de runtime |

- **Bugs reales encontrados por la calibración**: (1) el gate heredado usaba `--config` que **no existe en Stryker v10** (argumento posicional) — el run fallaba y el pipe sin `pipefail` lo ocultaba como falso pass → corregido en gate + script + test anti-regresión; (2) faltaba `plugins: ["@stryker-mutator/jest-runner"]` (sin él: "Cannot find TestRunner plugin jest"); (3) `risk-rules.js` (matriz de riesgo del harness) no tenía NINGÚN test.
- Los 12 sobrevivientes restantes son mutantes no-observables (defaults de string, literales de log, regex sin caso discriminante) — documentados, aceptados sobre el umbral `high: 80`.

### Pendientes

- Ninguno de los dos objetivos originales: `risk-rules.js` **95.24%** ✓ y `sitemap-builder.ts` **100%** ✓ (objetivo: 95%+ ambos) y **gate `--mutation` en CI para diffs HIGH** ✓ (paso en `ci.yml`, bloqueante en HIGH). Quedan 4 sobrevivientes no-observables (2 en risk-rules: literals benignos de Stryker; 2 en post-login).

## ✨ Dependencias: actualización dentro de ranges para cerrar lote de CVEs — 2026-11-08

> status: released
> release: v0.2
> date: 2026-11-08
> change_id: 2026-11-08-deps-audit-update
> module: infra
> tags: [deps, security, harness]

### Problema

Al validar el sync espejo (T1), el gate `audit_deps` pasaba en la mañana (exit 0) y luego falló: `pnpm audit` reportó **68 vulnerabilities (9 critical, 25 high)** — advisories nuevos del día: múltiples RCEs de Next.js (`<16.4.1`), handlebars, `@sentry/nextjs`, dompurify, sharp, postcss. Además el propio gate corrió fuera de tiempo (timeout 120 s bajo carga extrema del sistema, load ~49) y el typecheck real falló por un `TS7006` en el test nuevo.

### Solución Implementada

- **`pnpm update` (solo dentro de los ranges de `package.json`, majors intactos)**: `next ^16.1.6 → ^16.4.5` (parchea los RCE ≥16.3.3/16.4.1 y SSRF/cache-poisoning ≥16.3.8), `@sentry/nextjs 9.47.2`, `@tiptap/* 3.33.0`, `@playwright/test 1.65.0`, `drizzle-orm 0.45.4`, `pg 8.23.1`, `resend 6.37.0`, `eslint 10.14`, `typescript 5.9.3`, `tailwindcss/postcss 4.3.5/8.5.32`, etc. Resultado: **68 → 17 vulns (0 critical, 1 high)**.
- **Fix de typecheck**: `TS7006` anotado en `tests/unit/harness-sync.test.ts` (parámetro del filter, contexto `any` desde el módulo CJS sin tipos).
- **High restante (documentado, out-of-scope)**: `zod <4.6.6` (memoria con colecciones oversized) — parche solo en zod v4 = migración con breaking changes → follow-up.

### Archivos Modificados

- `package.json` (+41 ranges dentro de mismo major; nota: `next-auth` quedó como pin exacto `5.0.0-beta.32` por normalización de pnpm con prerelease)
- `pnpm-lock.yaml` (regenerado)
- `tests/unit/harness-sync.test.ts` (anotación TS7006)

### Tests

- Gates completos tras el update: typecheck, lint, unit, api, e2e, build (Next 16.1→16.4), secrets, sast, audit_deps (dentro de timeout) — `--all` al cierre.

### Pendientes

- Migración **zod v3 → v4** (único high restante; afecta schemas en `lib/validations/*`).
- Endurecer `audit_deps` con `set -o pipefail` en `lib/modules/harness/gates.js` (hoy el exit lo da `tail`; el fallo real fue timeout) — solo después de zod v4, para no dejar el gate permanentemente rojo.

## ✨ Harness: sync espejo skeleton→clon — upgrade path post-clon (T1) — 2026-11-08

> status: released
> release: v0.2
> date: 2026-11-08
> change_id: 2026-11-08-harness-sync-espejo
> module: infra
> tags: [harness, sync, infra, tests]

### Problema

El sync de harness era unidireccional StreetMove→skeleton con estado mono-fuente (`{last_src_sha}`), listas COPY/REVIEW inline sin testear y `git add -A` en el apply. Un clon del skeleton no tenía forma de recibir mejoras de la plantilla → cada clon se desvía para siempre (el REVIEW manual ya lo vivía el flujo StreetMove). Además el apply no era idempotente y el fanout de ~114 spawns de git por sync se colgaba bajo carga del sistema.

### Solución Implementada

- **Manifest único `harness-manifest.json`**: `copy` (51→49, dirs con `/` final = recursivos), `review` (57) y `never` (25→27, ahora explícito). Regla: toda entrada copy/review debe estar trackeada en git — verificada por unit test. Artefactos locales de opencode (`.opencode/package.json`, `.opencode/.gitignore`) movidos a `never`.
- **Motor testeable `lib/modules/harness/sync.js`** (CJS, patrón validate.js/evidence.js): `loadManifest` (JSON + disjuncción), `normalizeState` v2 con migración retrocompat del formato viejo (bajo `StreetMoveWebsite`), `getState`/`withUpdate` aíslan fuentes, `classify`, `expandEntries` (dirs recursivos), `planCopy`/`applyCopy` (byte-compare), `planReview` (**UN diff combinado** con `:(literal)` — 2 spawns en vez de ~114, y arregla el pathspec-glob que dejaba el diff de `app/api/auth/[...nextauth]/route.ts` siempre vacío), `buildReport`, `checkStatus`, `countBehind` (anti-injection: SHA validado por regex).
- **CLI fino `scripts/sync-harness.mjs`**: `--src` (agnóstico de dirección: upstream o skeleton→clon), `--src-id`, `--apply` (default dry-run) y **`--check`** (desfase con `exit 1`). **Commit selectivo** (`git add -- <rutas COPY copiadas + estado>`, jamás `git add -A` → el WIP del clon queda fuera), mensaje `chore(sync): harness desde <srcId>`, errores de git visibles, e **idempotente** (sin trabajo real ni SHA nuevo → sin reporte/estado/commit).
- **Estado por fuente**: `.validation/sync-state.json` v2 `{ sources: { srcId: {...} } }` — los flujos StreetMove y skeleton no se pisan.
- **`.env.example` trackeable**: la regla `.env*` del `.gitignore` lo ignoraba → los clones jamás lo recibían; añadida la negación `!.env.example` y el archivo se committea por primera vez.
- **Scripts**: `pnpm run harness:sync` / `pnpm run harness:check`.
- **Docs**: QUICKSTART §10 (propagación a clonados: script A + git-remoto/cherry-pick B, regla de ownership COPY auto/REVIEW manual) y AGENTS.md §Harness Sync reescrito (bidireccional, paridad byte con `.agents/agents.md`).

### Archivos Modificados

- Nuevos: `harness-manifest.json`, `lib/modules/harness/sync.js`, `tests/unit/harness-sync.test.ts`
- Editados: `scripts/sync-harness.mjs` (CLI fino), `package.json` (+2 scripts), `.gitignore` (`!.env.example`), `.env.example` (trackeado por primera vez), `AGENTS.md`, `.agents/agents.md`, `QUICKSTART.md`
- Artefactos: `production_artifacts/2026-11-08-harness-sync-espejo/technical-design.md`, `production_artifacts/2026-11-08-harness-sync-espejo/change-map.md`

### Tests

- Unit: `tests/unit/harness-sync.test.ts` (33: manifest real + disjunción + rutas trackeadas, validación de manifest corrupto, estado v2/legacy/aislamiento, classify, expand/plan/apply copy, git real en repo temporal con diff/countBehind/shaExists, planReview firstSync/diff/shaMissing/**regresión corchetes**, parseDiffMap, buildReport, checkStatus) + `tests/unit/agents-docs.test.ts` (9, paridad AGENTS.md).
- Acceptance manual con clon fake (evidencia): apply 1.32s → copy restaurado · review NO copiado (reporte generado) · never/WIP intactos y fuera del commit · estado v2 dual (legacy `StreetMoveWebsite` preservado) · 2º apply sin commit nuevo (idempotencia) · `--check` desfase exit 1 / al día exit 0 · dry-run upstream con `--src` ausente → error limpio.
- Verificación: `npx tsc --noEmit` 0 · suites verdes · `--all` completo al cierre.

### Pendientes

- **T2 (documentado en QUICKSTART §10)**: git nativo para clones con historia compartida (`remote template` + merge/cherry-pick por prefijo `harness:`) — complemento manual, sin código.
- **T3 (límite conocido)**: los tests del harness (`tests/unit/harness-*.test.ts`) no se propagan automáticamente vía sync; port manual por REVIEW cuando aplique.

## ✨ Harness: Task Size Classify (ODD) + madurez REST (RMM) en los agentes — 2026-11-08

> status: released
> release: v0.2
> date: 2026-11-08
> change_id: 2026-11-08-task-size-rmm
> module: infra
> tags: [harness, agents, process, docs, tests]

### Problema

El pipeline de `/ship-feature` era binario: pipeline completo de 7 agentes con artefactos obligatorios (spec → design → db → auth → implementación → ponytail → qa + evidence-manifest + loop-metrics) o nada. Los cambios menores pagaban la misma burocracia — el mismo problema que Gentle-AI v4 resuelve reemplazando el SDD de 8 fases por ODD. Además, el contract-first no declaraba nivel de madurez REST: el API vive de facto en Richardson L2 y nada documentaba cuándo correspondería L3 (HATEOAS), dejando la puerta abierta a sobreingeniería hipermmedia o a endpoints en L0/L1 sin criterio.

### Solución Implementada

- **Task Size — Classify (estilo ODD)**: nueva sección en `AGENTS.md` con tiers XS/S/M-L (criterio = impacto en contratos/DB/auth/UI, no líneas ni archivos), tabla de proceso y artefactos por tier, escalada automática a M/L si aparece DB/auth/contrato existente roto, override `--size xs|s|m` y principio "solo preguntar ante decisiones de producto genuinamente abiertas". Nota de que `/fix-problems` mantiene su escala S/M/L propia de severidad del triage.
- **`/ship-feature` con Classify**: paso 0.6 antes del @pm (imprime `📐 Task Size` antes del primer write), ramas XS/S/M-L, loop-metrics `--record` en XS, prompt + Quality Gate 2 del @architect con nivel RMM, y Artifact Completeness Validator condicional por tier (XS: 2 artefactos; S: +5; M/L: lista completa).
- **RMM en @architect**: declarar por grupo de API en technical-design.md el nivel Richardson — **nivel 2 mínimo** (recursos + verbos + códigos de estado + errores estructurados), **nivel 3 (HATEOAS) solo con autodescubrimiento declarado** (API pública a terceros, cliente genérico, evolución sin breaking changes) + Do not YAGNI. El Quality Gate 2 lo exige.
- **Convención documentada**: sección `## Contratos API — Richardson Maturity Model (RMM)` en `ARCHITECTURE.md` con tabla L0–L3 y estado real (L2, sin hipermmedia).
- **Template de cierre**: creado `.agents/templates/evidence-manifest.template.json` — referenciado en 4 lugares de la documentación pero inexistente; documenta completionClaim derivado (typecheck/unit_tests/build/secrets/migrations_check en pass; HIGH exige escalation-report.md).
- **Workflows Condicionales completadas**: la tabla lista los 6 comandos y aclara que la fuente ejecutable es `.opencode/commands/` (`.agents/workflows/` = espejo resumido).
- **Drift guard**: `tests/unit/agents-docs.test.ts` (9 tests) protege la paridad byte a byte AGENTS.md ↔ .agents/agents.md y la presencia de secciones Task Size/RMM y pasos Classify en ambos workflows.

### Archivos Modificados

- Editados: `AGENTS.md`, `.agents/agents.md` (espejo byte a byte), `.opencode/commands/ship-feature.md`, `.agents/workflows/ship-feature.md`, `.opencode/agents/architect.md`, `ARCHITECTURE.md`, `.gitignore`
- Nuevos: `tests/unit/agents-docs.test.ts`, `.agents/templates/evidence-manifest.template.json`

### Tests

- Unit: `tests/unit/agents-docs.test.ts` (9 tests: paridad byte AGENTS.md ↔ mirror, secciones Task Size/RMM, pasos Classify en ambos workflows, regla RMM en el agente @architect y en ARCHITECTURE.md).
- Verificación: `npx tsc --noEmit` 0 errores · `pnpm run test:unit` verde (1176 passed / 0 failed) · `validate-harness --docs --features` PASS · run completo `--all` posterior al cambio.

### Pendientes

- Ninguno bloqueante. Los artifacts de este change_id viven en `production_artifacts/2026-11-08-task-size-rmm/` (gitignored por convención del repo).

## ✨ Fase R — Rúbricas y evaluaciones versionadas + export PDF con branding — 2026-11-02

> status: released
> release: v0.2
> date: 2026-11-02
> change_id: 2026-11-02-rubricas-pdf
> module: admin
> tags: [rubrics, evaluations, pdf, blueprint, db]

### Problema

No existía un motor para evaluar sujetos con matrices de criterios puntuables: las rúbricas se manejaban fuera del sistema, no había historial versionado por sujeto/rúbrica, ni tendencia de evolución, ni una exportación imprimible del resultado. Se necesitaba el módulo completo (rúbricas → evaluaciones → publicación versionada → export PDF) **sin dominio de nicho** (el origen de referencia era de pádel; aquí todo es genérico) y con la misma barra de calidad del resto del back-office.

### Solución Implementada

- **Esquema + queries (@db-engineer, R1a)**: 6 tablas y 2 enums en la migración `drizzle/0012_fluffy_chameleon.sql` (idx 12 cronológico, **sin apply en Neon**): `rubrics` (archivar = soft, sin DELETE), `rubric_levels` (4 niveles fijos), `rubric_criteria`, `rubric_descriptors` (UNIQUE criterio+nivel), `evaluations` (`version` solo en publicadas + índice único parcial anti-carrera) y `evaluation_scores` (FKs sin cascade → historial protegido). Queries en `lib/db/queries/rubric.ts` y `lib/db/queries/evaluations.ts` con la publicación en **una transacción** (`INCOMPLETE` hard-block, `COALESCE(MAX(version),0)+1`, UPDATE condicionado a `draft` → doble submit = 409 `NOT_DRAFT`, 23505 → 409 `VERSION_CONFLICT`) y **ND-4 `RUBRIC_LOCKED`** al editar la matriz con evaluaciones existentes.
- **Motor puro (@admin-engineer, R1b)**: `lib/rubric/score.ts` (max/total/validación de publicación), `lib/rubric/radar.ts` (ejes = criterios, ≤8 renderizables, ND-11), `lib/rubric/evolution.ts` (`computeTrend` + `groupByRubric`), `lib/validations/rubric.ts` (9 schemas Zod) y `lib/audit/events-rubrics.ts` (audit post-commit).
- **API (@admin-engineer + @app-engineer, R1b)**: 14 operaciones documentadas en `lib/api-docs/spec.ts` — rubrics 4, evaluations 8 (incluida la del PDF) y 2 del sujeto (`/api/user/evaluations`), todas con `runtime=nodejs`, `guardAdmin(session,'rubrics.manage')` / `guardUser` + ACTIVE, y entradas en `lib/auth/protected-routes.ts`.
- **PDF (@app-engineer, R2)**: `lib/rubric/pdf.tsx` (server-only) genera el documento con `renderToBuffer` — barra de color de marca, logo embebido, **fallback a iniciales** cuando no hay logo o el logo es un SVG data-URL (react-pdf no lo rasteriza), radar de criterios omitido por encima de 8 y tabla siempre presente. Endpoint `GET /api/admin/evaluations/[id]/pdf/route.ts` → `application/pdf` + `Content-Disposition` + `Cache-Control: no-store`, **400 si el borrador no está publicado** (AC7) y 404 si no existe.
- **Branding (D4 + ND-2)**: `brand_color` (default `#3b82f6`) y `brand_logo_url` (default null) como claves **opcionales** en `settingsSchema` (`lib/marketing/schemas/entities.ts` — Zod strippeaba las claves desconocidas, por eso había que tocarla) + sección nueva "Branding de evaluaciones (PDF)" en `components/admin/marketing/settings-form.tsx` + resolvers puros que **nunca lanzan** en `lib/rubric/branding.ts` (patrón `domain-settings.ts`, DB caída = defaults). `.env.example` sin cambios (ND-10).
- **UI (@admin-engineer, R3)**: `/admin/rubrics` (lista con filtro de estado, creación/edición de la matriz título + criterios × 4 descriptors, activar/archivar, panel de matriz en `?r={id}` con `key`) y `/admin/evaluations` (lista, creación con selectores de sujetos ACTIVE y rúbricas active servidos por el server component — **0 endpoints nuevos**, scorer en `?e={id}` con total en vivo, cobertura del sujeto, guardar/publicar con feedback de versión, warnings `ALREADY_PUBLISHED` e `INCOMPLETE` + `missingCriteria`, panel de serie con tendencia y botón PDF). Estados default/loading/error/empty calcos de `components/admin/{media,galleries}`; nav del back-office +2 entradas condicionales con `hasCapability(role,'rubrics.manage')` (patrón D11).
- **Dependencia ESM en Jest (@app-engineer, R2)**: `@react-pdf/renderer` es ESM-only (`"type":"module"`), así que `jest.config.js` transforma los `.js` de `node_modules` con `scripts/jest-node-transform.js` (SWC que ya trae Next — cero deps nuevas) y resuelve los subpaths solo-`import` de `@react-pdf/*` con `scripts/jest-resolver.js` (reintento con la condición `import` **solo** para ese prefijo). El código del proyecto sigue pasando por ts-jest.

### Archivos Modificados

- **Nuevos**: `lib/rubric/pdf.tsx`, `lib/rubric/branding.ts`, `app/api/admin/evaluations/[id]/pdf/route.ts`, `app/admin/rubrics/page.tsx`, `app/admin/evaluations/page.tsx`, `components/admin/rubrics/rubric-form-dialog.tsx`, `components/admin/rubrics/rubric-list.tsx`, `components/admin/rubrics/rubric-matrix-editor.tsx`, `components/admin/evaluations/evaluations-table.tsx`, `components/admin/evaluations/evaluation-scorer.tsx`, `components/admin/evaluations/series-panel.tsx`, `scripts/jest-node-transform.js`, `scripts/jest-resolver.js`, `tests/unit/rubric/pdf-smoke.test.ts`, `tests/unit/rubric/branding.test.ts`, `tests/api/admin/evaluations/pdf-happy.spec.ts`, `tests/e2e/admin-rubrics.spec.ts`
- **Editados**: `lib/marketing/schemas/entities.ts` (ND-2, 2 keys opcionales), `components/admin/marketing/settings-form.tsx` (sección branding), `lib/api-docs/paths/admin-evaluations.ts` (+op PDF), `lib/api-docs/schemas/marketing.ts` (+2 keys en `SettingsInput`), `lib/api-docs/spec.ts`, `tests/unit/api-docs-rubric-ops.test.ts` (13 → 14 ops), `hooks/use-admin-fetch.ts` (skip sin URL), `app/admin/layout.tsx` (+2 links D11), `jest.config.js`, `package.json`/`pnpm-lock.yaml` (+`@react-pdf/renderer`), `FEATURES.md`, `ARCHITECTURE.md`
- **Sin cambios (verificado)**: `.env.example`, `lib/db/schema.ts`, `drizzle/` fuera de `0012`, capability `rubrics.manage`, `auth.ts` y guards existentes, endpoints R1b

### Tests

- Unit: `tests/unit/rubric/pdf-smoke.test.ts` (3: `%PDF` real con datos mínimos, fallback de iniciales con logo SVG, radar omitido con >8 criterios — timeout explícito 30 s), `tests/unit/rubric/branding.test.ts` (6: resolvers puros + `getBrandSettings` con caché mockeada y DB caída), `tests/unit/api-docs-rubric-ops.test.ts` (14 ops spec ↔ ruta + 0 deriva de dominio) y los R1 existentes (motor, validaciones, publish-tx con SQL real, list-counts).
- API: `tests/api/admin/evaluations/pdf-happy.spec.ts` (200 `%PDF` + headers, 400 `NOT_PUBLISHED`, 404/400 id, 403 EDITOR) con skips ambientales (sin `DATABASE_URL`, sin servidor, migración 0012 sin apply).
- E2E: `tests/e2e/admin-rubrics.spec.ts` — crear rúbrica completa (2 criterios × 4 descriptors) → activar → crear evaluación → puntuar → guardar → publicar v1 → serie con tendencia → **descarga del PDF con body `%PDF`** (AC4).
- Verificación: `npx tsc --noEmit` 0 · `pnpm run lint` 0 errores · `pnpm run test:unit` verde (suite completa, 0 fallos).

### Dependencias

- **+`@react-pdf/renderer ^4.9.0`** (2ª dep del roadmap, D3 — server-only, sin deps nativas, peer `react ^19` ✓ con React 19.2/Next 16). Lockfile commiteado; el diff de `package.json` es solo esa dependencia.

### Variables de Entorno

- Ninguna nueva (ND-10): el branding vive en `marketing_settings` y el PDF es una dependencia npm. `.env.example` byte-idéntico.

### Diseño UX/UI

- Patrón heredado de `components/admin/{media,galleries,contacts}`: server component dueño de la selección (`?r=` / `?e=`), client components con `useAdminFetch`, Sonner para feedback, estados vacío/cargando/error con reintentos y re-mount por `key` (A12) al cambiar de entidad.
- Matriz de rúbrica como tabla criterio × 4 niveles (sin drag & drop, sortOrder fijo por la escala); scorer con `Select` por criterio, comentario por criterio y total en vivo; publicación deshabilitada hasta completar todos los criterios (el hard-block `INCOMPLETE` también se informa si llega desde la API).
- Accesibilidad: `aria-label` en todos los controles de icono, labels asociados por `htmlFor`, tablas con `sr-only` en la columna de acciones y contraste sobre los tokens del design system (sin colores nuevos).

### Pendientes

- **Migración 0012 sin apply en Neon** (convención: apply en deploy): `pnpm run db:migrate` + `pnpm run db:verify` + verificar `rubrics`/`evaluations` en `information_schema.columns` (orden de apply: 0010 → 0011 → 0012). En PG local sí está aplicada.
- **Fuera de scope documentado**: trigger de notificación al publicar (ND-8), vista del sujeto `/evaluaciones` (D7, recortable — llega como follow-up), notificación push/inbox al publicar y dedup retroactivo de evaluaciones.

## ✨ Fase Q — Media forense: dedup SHA-256 + clasificación EXIF de uploads — 2026-11-01

> status: released
> release: v0.2
> date: 2026-11-01
> change_id: 2026-11-01-media-forense
> module: admin
> tags: [media, forensics, db, api]

### Problema

La media library aceptaba subidas sin verificar duplicados ni provenance: un admin podía subir el mismo archivo N veces (blob storage y filas duplicadas) y no había forma de saber si una imagen era reciente, antigua o manipulada (fecha futura / GPS imposible). Se necesitaba dedup por contenido binario y clasificación forense advisory **sin bloquear uploads legítimos**.

### Solución Implementada

- **Dedup pre-check + índice único (@db-engineer)**: `POST /api/admin/media` calcula SHA-256 del buffer en memoria → `getFileBySha256` → si existe responde **409 `{error:"DUPLICATE", existingFile:{id,blobUrl,originalName,createdAt}}` ANTES de `blobPut`** (un duplicado nunca gasta storage). La race de dos uploads simultáneos la cierra el índice parcial único `uploaded_files_sha256_unique` (WHERE sha256 IS NOT NULL) → catch 23505 → rollback blob + re-fetch + 409 (mismo patrón `isUniqueViolation` de galleries; re-fetch sin fila ⇒ 500 degradado, DD3).
- **5 columnas forenses (@db-engineer, migración 0011 `lyrical_firestar`, SIN apply)**: `sha256 varchar(64)` NULL, `exif_lat`/`exif_lng` doublePrecision, `exif_taken_at` timestamp, `provenance varchar(20) NOT NULL DEFAULT 'UNVERIFIED'` (varchar, no pgEnum — sin ALTER TYPE en deploy; O3 verificado: el SQL sale `DEFAULT 'UNVERIFIED' NOT NULL` → backfill 0 downtime). Sin jsonb (el dedup necesita índice sobre el hash); sin backfill de sha256 en filas viejas (quedan NULL + UNVERIFIED).
- **Lib forense (@app-engineer)**: `lib/media/metadata.ts` — `extractMediaMetadata(buffer)` con `exifr.parse(buffer,{gps:true})` **sin `pick`** (restringir tags descarta lat/lng del GPS IFD), sin sharp, try/catch → `null`, **nunca lanza ni bloquea el upload**. `lib/media/forensics.ts` — `classifyProvenance({exif,now?,maxAgeDays?})` pura con precedencia estricta **SUSPICIOUS** (fecha futura >24h o coords ∉ rango) > **OLD_PHOTO** (>7d, `maxAgeDays` custom) > **TRUSTED** (fecha y/o GPS en umbrales) > **UNVERIFIED** (sin EXIF o sin fecha ni GPS). `DUPLICATE` jamás se persiste (es estado de respuesta del endpoint). Sin haversine/shouldRejectPhoto (acoplados a baches — out of scope).
- **Cableado POST**: orden anti-huérfanos parse → buffer → hash → dedup 409 → exif → classify → pathname → blobPut → createFile(+5) → audit(+`sha256`,`provenance`) → 201; GET/DELETE y guards (`media.manage`) intactos; `lib/validations/media.ts` sin cambios (valida input, no respuesta). **O2 (audit-dentro-del-try) es un bug latente preexistente — NO tocado.**
- **UI (@app-engineer)**: `media-grid.tsx` badge de provenance por tile (`absolute left-2 bottom-2` — `right-2 top-2` reservado a botones hover): TRUSTED verde / OLD_PHOTO ámbar / SUSPICIOUS rojo / UNVERIFIED neutro, con `aria-label`. `upload-dialog.tsx`: rama `res.status === 409` antes del throw genérico → Sonner "Archivo duplicado — ya existe en la biblioteca" + URL existente, sin fila nueva ni reload.
- **API docs**: POST media documentado con respuesta 409 (`DuplicateFileResponse`) y `UploadedFile` +5 campos en `lib/api-docs/`.

### Archivos Modificados

- **Nuevos**: `lib/media/metadata.ts`, `lib/media/forensics.ts`, `drizzle/0011_lyrical_firestar.sql`, `drizzle/meta/0011_snapshot.json`, `tests/fixtures/photo-with-gps.jpg`, `tests/fixtures/photo-no-exif.jpg`, `tests/unit/media-forensics.test.ts`, `tests/unit/db/uploaded-files-forensics-schema.test.ts`, `tests/api/admin/media/media-dedup.spec.ts`, `production_artifacts/2026-11-01-media-forense/db-plan.md`, `production_artifacts/2026-11-01-media-forense/migration-notes.md`
- **Editados**: `lib/db/schema.ts` (+5 col + índice parcial), `lib/db/queries/files.ts` (`getFileBySha256` + `createFile` ext.), `drizzle/meta/_journal.json` (idx 11), `app/api/admin/media/route.ts` (dedup/exif/classify/23505), `components/admin/media/media-grid.tsx`, `components/admin/media/upload-dialog.tsx`, `lib/api-docs/paths/admin-media.ts`, `lib/api-docs/schemas/media.ts`, `package.json`/`pnpm-lock.yaml` (+exifr), `tests/unit/media-endpoints.test.ts`, `tests/unit/tenant-schema.test.ts`, `tests/unit/db/files-queries.test.ts`, `tests/e2e/admin-media.spec.ts`
- **Sin cambios (verificado)**: `lib/validations/media.ts`, `lib/blob/client.ts`, `auth.ts` y `lib/auth/**`, guards, GET/DELETE del endpoint, `.env.example`

### Tests

- Unit: `tests/unit/media-forensics.test.ts` (15: extracción con fixtures EXIF copiadas de baches + corrupto/vacío → null, clasificación con `now` inyectado, precedencia, `maxAgeDays` custom), `tests/unit/db/uploaded-files-forensics-schema.test.ts` (6: tipos exactos, defaults O3, índice parcial, DDL 0011 + journal idx 11), `tests/unit/db/files-queries.test.ts` (+4: `getFileBySha256` hit/miss + `createFile` forense/retrocompat), `tests/unit/media-endpoints.test.ts` (+4: pre-check 409 sin blobPut, carrera 23505 → blobDelete + 409, re-fetch vacío → 500, audit con sha256/provenance).
- API: `tests/api/admin/media/media-dedup.spec.ts` (nuevo — 201/409 + aserción SQL 1 fila con ese sha256; skip ambiental sin DATABASE_URL/servidor/BLOB token/migración 0011). `media-happy.spec.ts` sin cambios (ya cubre el 201 happy-path con SQL real).
- E2E: `tests/e2e/admin-media.spec.ts` extendido (badge visible tras upload + re-subida duplicada → Sonner "Archivo duplicado" sin incremento del contador de archivos).
- **O1 verificado al correr**: exifr trae build UMD como `main` (dual UMD+ESM, no ESM puro) → funciona en ts-jest sin tocar `jest.config.js`.

### Dependencias

- **+`exifr ^7.1.3`** (única dep nueva, D3 — pure JS ~50 kB; `sharp` rechazada). Lockfile commiteado.

### Pendientes

- **0011 sin apply en Neon** (convención: apply en deploy): `pnpm run db:migrate` + `pnpm run db:verify` + verificar las 5 columnas y el índice (checklist en `production_artifacts/2026-11-01-media-forense/migration-notes.md`). Orden de apply: 0010 → 0011 (ambas pendientes). Sin PG local en esta sesión → dedup 409 real con SQL pendiente de verificación en deploy.
- **Out-of-scope documentado**: backfill retroactivo de sha256 en filas viejas (follow-up si se quiere dedup retroactivo); forense en `galleries/.../images` (upload por URL — DD2, contrato futuro `sha256=NULL` + `provenance_source='external'`).

## ✨ Fase P — Multi-tenancy por schema Postgres (mecanismo dormante) — 2026-11-01

> status: released
> release: v0.2
> date: 2026-11-01
> change_id: 2026-11-01-multitenancy
> module: db
> tags: [multitenancy, db, auth, scaffold]

### Problema

El skeleton era single-tenant por diseño: `lib/db/index.ts` exponía un único pool contra `public` y no existía mecanismo para servir a varios clientes sin duplicar deploy/DB. Se necesitaba el cimiento de multi-tenancy (por schema Postgres, patrón de baches) como scaffold **dormante y 100% aditivo**: resolución de tenant por request, aislamiento real a nivel de schema, provisioning reproducible de tenants nuevos y tabla `tenants`, sin tocar el comportamiento actual (sin tenant configurado ⇒ byte-igual al baseline).

### Solución Implementada

- **Mecanismo de aislamiento (@db-engineer)**: `lib/db/tenant.ts` — `resolveTenantSlug` (orden header gated → subdominio → cookie → env → `null`), `sanitizeTenantSlug` anti path-injection (`^[a-z0-9_]{2,100}$`), `extractSubdomain` solo contra `NEXT_PUBLIC_TENANT_BASE_DOMAIN` configurado o `<slug>.localhost[:puerto]` (dev), `withTenant`/`withPublic` como Únicos emisores de `SET search_path` en runtime — siempre `SET LOCAL` dentro de transacción (nunca global: contamina el pool compartido), `TenantNotFoundError` (404) + `assertTenantExists`. Sin caché de tenants (YAGNI en P — ver @ponytail-reviewer).
- **Anti-spoof (D4, revisión @auth-security)**: kill-switch `TENANT_ALLOW_HEADER` **default OFF** — el header `x-tenant-slug` solo se lee con `1`/`true` (en prod multi-tenant NUNCA se activa); usuarios/sesiones/audit siguen en `public` compartido con la capability matrix intacta (sin RBAC por tenant en P).
- **Template + esquema por tenant (@db-engineer)**: `lib/db/tenant-schema.ts` — factory `tenantSchema(slug)` (enum `contact_status` sin calificar, resuelto vía search_path `slug, public`) + template `app_template` expuesto a drizzle-kit; migración `drizzle/0010_curly_namor.sql` = `CREATE SCHEMA app_template` + tabla `tenants` (slug unique, status, settings jsonb) + `app_template.contact_messages` (+ índice); `drizzle.config.ts` suma el tenant-schema. Regla anti-drift: toda migración que toque tabla tenant-domain actualiza **ambos** `schema.ts` y `tenant-schema.ts` (test de paridad).
- **Provision idempotente (@db-engineer)**: `scripts/provision-tenant.ts` — descubre migraciones del `drizzle/meta/_journal.json` en orden idx (anti-drift sobre baches), selecciona solo statements `"app_template"` (el DDL público queda excluido; mixto ⇒ warn+skip), reemplaza slug, ejecuta en UNA transacción sobre `pg.Client` dedicado con `SET LOCAL search_path`, idempotente por statement (`to_regclass`/`pg_indexes`), rechaza `app_template`/malformado, `--dry-run` sin DB. **No** crea fila en `public.tenants` (registro = Fase Q).
- **Retrocompat (D3)**: `public` = tenant por defecto; sin tenant la resolución → `null` → `lib/db/index.ts` byte-igual, cero route handlers tocan la resolución (dormante). El wiring de consumo llega en Fase Q/R como primera línea de cada route handler (nunca proxy/Edge — `pg` no corre en runtime Edge).
- **Verificación AC-2 con PG local (@app-engineer)**: `tests/unit/tenant-isolation.test.ts` — integración SQL-directa con skip ambiental sin `DATABASE_URL` (patrón de los API tests): provisiona 2 tenants con el script real (CLI), escribe con `withTenant(A)` y verifica que las filas **no** se leen desde `withTenant(B)`, `withPublic` ni el `db` base (sin tenant = baseline), que `SHOW search_path` vuelve al default tras COMMIT y ROLLBACK, concurrencia pool max 5 sin cruzar schemas, idempotencia del provision y 404 de `assertTenantExists`. **0010 aplicada en PG local** (`pnpm run db:migrate` + `db:verify` ✅); Neon queda pendiente por convención.

### Archivos Modificados

- **Nuevos**: `lib/db/tenant.ts`, `lib/db/tenant-schema.ts`, `lib/db/queries/tenant-queries.ts`, `scripts/provision-tenant.ts`, `drizzle/0010_curly_namor.sql`, `drizzle/meta/0010_snapshot.json`, `tests/unit/tenant-resolution.test.ts`, `tests/unit/tenant-schema.test.ts`, `tests/unit/provision-tenant.test.ts`, `tests/unit/tenant-isolation.test.ts`, `tests/unit/db/tenant-queries.test.ts`, `production_artifacts/2026-11-01-multitenancy/app-notes.md`
- **Editados**: `lib/db/schema.ts` (+tabla `tenants`), `drizzle.config.ts` (+tenant-schema), `drizzle/meta/_journal.json` (idx 10), `.env.example` (+3 vars tenant), `ARCHITECTURE.md` (+sección Multi-tenancy), `FEATURES.md` (esta entrada)
- **Sin cambios (verificado)**: `lib/db/index.ts` (byte-igual), `auth.ts` y `lib/auth/**`, `app/**` y `components/**` (cero route handlers/UI), `lib/api-docs/spec.ts` (cero endpoints nuevos — spec §9)

### Tests

- Unit (Jest, puros): `tests/unit/tenant-resolution.test.ts` (19: precedencia, kill-switch, sanitize, subdominio, 404, SET LOCAL-only), `tests/unit/tenant-schema.test.ts` (11: factory por slug, paridad contact_messages, DDL template), `tests/unit/provision-tenant.test.ts` (11: journal anti-drift, split, filtro, replace, rechazos), `tests/unit/db/tenant-queries.test.ts` (3: fila, null, error).
- Unit + PG local (skip ambiental sin `DATABASE_URL`): `tests/unit/tenant-isolation.test.ts` (6: AC-2 aislamiento + COMMIT/ROLLBACK sin leakage + concurrencia, AC-4 idempotencia, AC-7 404, sanidad). Cómo correrlo: `DATABASE_URL="postgresql://qa:qa@localhost:5433/skeleton" npx jest tests/unit/tenant-isolation.test.ts --coverage=false` → **6/6 passed** (2026-11-01); sin DATABASE_URL → 6 skipped.
- Sin API/E2E nuevos: cero endpoints y cero UI en P (justificado en spec §9 — el mecanismo está dormante).

### Variables de Entorno

- `TENANT_DEFAULT_SLUG=` (vacío ⇒ `null` = single-tenant), `NEXT_PUBLIC_TENANT_BASE_DOMAIN=` (vacío ⇒ solo `<slug>.localhost` en dev), `TENANT_ALLOW_HEADER=0` (kill-switch header, **default OFF**) — documentadas en `.env.example`. (Nota @ponytail-reviewer: `TENANT_CACHE_TTL_MS` del diseño fue eliminada en revisión — YAGNI en P dormante, ver `ponytail-review-report.md`.)

### Pendientes

- **0010 sin apply en Neon** (convención: migraciones se aplican en deploy): al aplicar correr `pnpm run db:migrate` + `pnpm run db:verify` y verificar `public.tenants` + schema `app_template` (checklist en `production_artifacts/2026-11-01-multitenancy/migration-notes.md`).
- **Wiring de consumo (Fase Q/R)**: los route handlers aún no llaman `resolveTenant`/`withTenant` (dormante por diseño); registro CRUD de tenants + selector admin = Fase Q; consumo de endpoints existentes módulo a módulo = Fase Q/R.

## ✨ Fase O — Tooling/Infra: db-verify + backup, smoke + CI-sha gate, sesiones admin, Swagger UI, dashboard real, higiene de warnings — 2026-11-01

> status: released
> release: v0.2
> date: 2026-11-01
> change_id: 2026-11-01-tooling-infra
> module: infra
> tags: [tooling, ci, admin, docs, harness]

### Problema

El harness no tenía verificación automatizada de columnas tras migrar (AGENTS.md obliga `information_schema` manual), ni backup de la DB Neon (los datos podían perderse sin rollback posible), ni gate que verificara que el deploy de producción corresponde a un sha con CI verde (smoke podía aprobar deploys con rojo de CI), y el post-deploy no tenía smoke automatizado (los pasos existían cableados pero sin script que los activara). El back-office carecía de gestión de sesiones (un admin no podía revisar ni revocar sesiones activas), de documentación OpenAPI navegable (el spec existía como lib pero sin route ni página) y de dashboard real (`/admin` era un placeholder). Además el repo acumulaba 3 warnings de higiene: `api_integration` falso positivo por el happy de step-up, y `helpers.ts` (502) + `protected-routes.ts` (505) sobre el límite de 500 líneas del gate `file_size`.

### Solución Implementada

- **Bloque 1 — @db-engineer (E2+E5)**: `scripts/verify-migration-columns.js` (port latampay: exports puros `parseAddColumns`/`selectMigrations`/`parseArgs`, `pg` dep prod, journal de 10 tags, exit 0/1/2) + `db:verify` en package.json + `tests/unit/db-verify.test.ts` (12 tests). `scripts/db-backup.sh` + `.github/workflows/db-backup.yml` (port StreetMove byte-fiel: `pg_dump -Fc | gzip` → `gzip -t` + `pg_restore --list` → PUT Blob → retención) con **D11/adjust M4**: `DRY_RUN=1` bypasea ambos checks de env y sale 0 tras integridad (sin upload/prune), fallback `DATABASE_BACKUP_URL:-$DATABASE_URL`, workflow skip-warn si faltan secrets (run verde con `::warning::`).
- **Bloque 2 — @app-engineer (E1+E3, BLOCKING-1 resuelto)**: `scripts/smoke-lib.js` (CJS puro: `SMOKE_CHECKS=[health json-sha, home marker]`, `evaluateCheck` con `expectedSha` — sha ausente/distinto ⇒ FAIL deploy viejo; sin `REQUIRED_SECURITY_HEADERS` por D9) + `scripts/smoke.mjs` (port latampay, `expectedSha = --sha || $GITHUB_SHA || null`, UA `skeleton-smoke/1.0`) + `scripts/select-validate-check.js` (port byte-fiel, Runs API `name==="CI"`+`main`, stdin event-based, nunca throw) + step **"Verify CI del sha en verde (G1)"** en `post-deploy.yml` con **polling ×50 ≈17 min** (BLOCKING-1: el diseño original hacía 1 consulta y fallaba en casi cada push) + `actions: read` en permissions + `smoke` en package.json. Los pasos smoke preexistentes (hashFiles) se activaron solos (D7, sin editarlos).
- **Bloque 3 — @auth-security + @admin-engineer (E4 sesiones, 5 ops `users.manage`)**: `lib/validations/sessions.ts` (list query limit/offset/userId/status active|all + settings 1..1440 + params uuid) · `auditSessionsRevoked`/`auditSessionConfigUpdated` (batch, sin spam) · 5 entries en `protected-routes.ts` (D3: **auto-revocación permitida**, nota en la UI) · `lib/db/queries/admin-sessions.ts` (**select seguro sin `token`**, join O4 `userEmail`, status derivado, where compartido, `.returning`) · 4 route handlers house-pattern (404 = returning/lookup vacío; audit solo en mutaciones) · UI `/admin/sessions` (`validateAdmin('users.manage')`, tabla con filtros por URL + revoke por fila con AlertDialog **texto D3 si es la propia sesión** + revoke-todas-por-usuario + form TTL con Sonner; nav "Sesiones" condicional) · api-docs 5 ops (`admin-sessions.ts` + schemas) · tests: `guard.spec.ts` (401 ×5 · 403 USER/EDITOR/LOCKED · 400 uuid) + `sessions-happy.spec.ts` (SQL real: 2 sesiones → list sin token → revoke → 404 → revoke-user → settings + audit rows) + `admin-sessions-queries.test.ts` (mock: clamps, cero `token`, `.returning`).
- **Bloque 4 — @app-engineer (E6 Swagger, BLOCKING-2 resuelto)**: `app/api/docs/route.ts` (port StreetMove byte-fiel: `force-static`, CORS `*`, cache 1h) + `app/api-docs/page.tsx` (**CDN swagger-ui-dist@5 jsDelivr** + spec embebido `\u003c` anti-injection + init en `window load` + fallback visible `/api/docs` + `robots noindex`; sin `presets:"minimal"` — M5) + **BLOCKING-2**: `next.config.mjs` CSP += `https://cdn.jsdelivr.net` en `script-src` **y** `style-src` (con comentario; opción (a) del design-review) + `api-docs` en RESERVED_SLUGS + `buildRobots` disallow += `/api-docs` + test sitemap actualizado.
- **Bloque 5 — @admin-engineer (E7 dashboard, D1 sin endpoint)**: `countUsersByRole()` (groupBy + defaults 4 roles) + `lib/admin/dashboard-metrics.ts` (`getDashboardMetrics` con Promise.all + degradación a defaults por query + `buildDashboardMetrics` puro) + `app/admin/page.tsx` placeholder → **cards RSC** (Usuarios con chips por rol, Sesiones activas, Términos con versión vigente, Últimos 5 audit; links condicionales a `users.manage`/`audit.view`/`marketing.settings` — M9 sin vías muertas para EDITOR). M2 aplicado: `listAuditLogs` importado directo de `@/lib/db/queries/audit` (el index NO lo exporta) y consumido como `{logs}`.
- **Bloque 6a — @auth-security (higiene D12-D14)**: split `lib/audit/events-notifications.ts` (7 fns push/notifications, `import type AuditContext` sin ciclo, re-exports explícitos en `helpers.ts` → 502→424, `helpers.test.ts` **sin editar** sigue verde) · split `lib/auth/protected-routes-marketing.ts` (`marketingRouteProtection` con los dos rangos M1: content+settings y galleries+public+translations; NOTIFICATIONS se queda en base; compose `{...marketing, ...base}` con `RouteKey` intacto → 547→~285, test de composición nuevo) · `step-up-happy.spec.ts` sin el 403 precondicional (ya en `step-up.spec.ts` L85/L98) → ratio 0% → **`api_integration` limpio**.

### Archivos Modificados

- **Nuevos**: `scripts/verify-migration-columns.js`, `scripts/db-backup.sh`, `scripts/smoke-lib.js`, `scripts/smoke.mjs`, `scripts/select-validate-check.js`, `.github/workflows/db-backup.yml`, `lib/validations/sessions.ts`, `lib/db/queries/admin-sessions.ts`, `app/api/admin/sessions/route.ts`, `app/api/admin/sessions/[id]/revoke/route.ts`, `app/api/admin/sessions/user/[userId]/revoke/route.ts`, `app/api/admin/session-settings/route.ts`, `app/admin/sessions/page.tsx`, `components/admin/sessions/sessions-table.tsx`, `components/admin/sessions/session-settings-form.tsx`, `lib/api-docs/paths/admin-sessions.ts`, `lib/api-docs/schemas/sessions.ts`, `app/api/docs/route.ts`, `app/api-docs/page.tsx`, `lib/admin/dashboard-metrics.ts`, `lib/audit/events-notifications.ts`, `lib/auth/protected-routes-marketing.ts`, `tests/unit/db-verify.test.ts`, `tests/unit/smoke.test.ts`, `tests/unit/select-validate-check.test.ts`, `tests/unit/db/admin-sessions-queries.test.ts`, `tests/unit/dashboard-metrics.test.ts`, `tests/unit/auth/protected-routes-composition.test.ts`, `tests/api/admin/sessions/guard.spec.ts`, `tests/api/admin/sessions/sessions-happy.spec.ts`, `tests/e2e/admin-dashboard.spec.ts`
- **Editados**: `package.json` (+db:verify, +smoke), `.env.example` (+DATABASE_BACKUP_URL), `.github/workflows/post-deploy.yml` (+actions:read +step G1 polling), `lib/audit/helpers.ts` (+2 audit fns; −7 fns → re-exports), `lib/auth/protected-routes.ts` (+5 sesiones; split D13 → compose), `lib/db/queries/users.ts` (+countUsersByRole), `app/admin/page.tsx` (placeholder → cards), `app/admin/layout.tsx` (+nav Sesiones), `next.config.mjs` (CSP += cdn.jsdelivr.net script+style), `lib/marketing/reserved-slugs.ts` (+api-docs), `lib/marketing/sitemap-builder.ts` (disallow += /api-docs), `lib/api-docs/spec.ts` (compose 5 ops sesiones), `tests/unit/audit/helpers.test.ts` (+2 eventos), `tests/unit/db/users-queries.test.ts` (+groupBy/countUsersByRole), `tests/unit/marketing/sitemap.test.ts` (disallow), `tests/api/auth/step-up-happy.spec.ts` (−403 precondicional, D14)
- **Sin cambios (verificado)**: `lib/db/schema.ts`, `drizzle/**` (0 DDL — AC5 de la fase), `auth.ts`/JWT callback (revoke opera via DB read), `lib/auth/role-utils.ts` (users.manage ya existía), `lib/modules/harness/api-integration.js` (gate intacto), `post-deploy.yml` pasos smoke (D7: hashFiles)

### Tests

- Unit (Jest): `db-verify.test.ts` (12), `smoke.test.ts` (18), `select-validate-check.test.ts` (11), `admin-sessions-queries.test.ts` (clamps, where compartido, cero token, returning), `dashboard-metrics.test.ts` (puro: populated/terms null/audit vacío/ISO), `protected-routes-composition.test.ts` (marketing + sesiones + suma sin colisiones), edits: `tests/unit/audit/helpers.test.ts` (+SESSIONS_REVOKED/SESSION_CONFIG_UPDATED), `users-queries.test.ts` (+groupBy defaults), `sitemap.test.ts` (+/api-docs).
- API (Playwright, skips ambientales): `tests/api/admin/sessions/guard.spec.ts` (401 ×5 ops · 403 USER/EDITOR/LOCKED · 400 uuid — basename guard → exento del ratio), `tests/api/admin/sessions/sessions-happy.spec.ts` (SQL real 5 ops + audit rows; **sin aserciones 401/403**), `tests/api/auth/step-up-happy.spec.ts` (rebalanceado: 0/1 guard → gate limpio).
- E2E (Playwright): `admin-dashboard.spec.ts` (skip ambiental; sin sesión → login; SUPER_ADMIN → cards + click a /admin/users; USER → /dashboard).
- Regresión: `npx tsc --noEmit` 0 · `pnpm run lint` 0 errores · `pnpm run test:unit` verdes · `node scripts/check-api-integration.js` → **exit 0 (0 warnings)** · `--file-size` → 0 warnings.

### Variables de Entorno

- **Nueva (solo secret GitHub, documentada en `.env.example`)**: `DATABASE_BACKUP_URL` (URL Direct/unpooled de Neon para `db-backup.yml`; sin ella el cron corre verde con warning). Sin variables de runtime nuevas (D16).

### Pendientes consolidados (para @qa-release/@qa-fix)

- **Secrets**: configurar `DATABASE_BACKUP_URL` en GitHub tras merge (el dry-run local de `db-backup.sh` quedó documentado como SKIPPED — no hay `pg_dump` en esta máquina).
- Swagger `/api-docs` abierto en browser para confirmar render desde CDN con la CSP (verificación manual documentada en release-report).
- E2E/API con DB real (PG local o NeonDB): `sessions-happy.spec.ts` + `admin-dashboard.spec.ts` completos (skips ambientales hoy sin DATABASE_URL/servidor).

## ✨ Fase N — Términos activos + hardening de sesión (step-up, idle timeout, cookie consent) — 2026-11-01

> status: released
> release: v0.2
> date: 2026-11-01
> change_id: 2026-11-01-terms-hardening
> module: auth
> tags: [terms, security, session, ui, api]

### Problema

El skeleton no tenía mecanismo de re-autenticación para acciones sensibles del back-office (un admin con la sesión robada podía cambiar roles/bloquear usuarios sin fricción), no existía aceptación de Términos y Condiciones (las tablas `terms_versions`/`user_terms_acceptance` llevaban desde la migración 0001 sin consumo), el GTM de Fase E se inyectaba a todos los visitantes sin consent ePrivacy, y la sesión privada no expiraba por inactividad (sliding session indefinida mientras hubiera actividad de pestaña).

### Solución Implementada

- **Step-up re-auth (@auth-security, backend ya landado)**: cookie httpOnly **firmada** HMAC `step_up_verified` atada al userId (deviación D3: `@auth/core` 0.41.3 no inyecta `request` en el callback jwt — se lee vía `next/headers`; sin firma, sesión robada auto-emite el claim) → claim `session.user.stepUpVerifiedAt` recalculado por request → guard `requireStepUp()` (TTL env `STEP_UP_TTL_MINUTES`, default 5 min, clamp ≥1; decide por frescura, no presencia) consumido por `PATCH users/[id]/role|status` tras `guardAdmin`. Verify `POST /api/auth/step-up/verify` (401/403 LOCKED/400 genérico/429 rate-limit por IP) + audit `STEP_UP_VERIFIED` (evento nuevo).
- **F3-UI step-up (@admin-engineer)**: `hooks/useStepUp.ts` + `components/auth/step-up-modal.tsx` (Dialog no dismissible, password + show/hide, error 400) — `user-actions.tsx` mapea el 403 `STEP_UP_REQUIRED` ⇒ modal ⇒ **reintenta el MISMO PATCH** (reactivo, no proactivo).
- **F1 cookie consent (@app-engineer/@admin-engineer)**: `lib/analytics/consent.ts` (cookie no-httpOnly `cookie_consent` 365d SameSite=Lax + localStorage espejo + dataLayer `consent_update`) + banner `cookie-consent.tsx` (Aceptar/Rechazar, **sin X** — ePrivacy; accept ⇒ reload) + **gate server-side** en `app/(public)/layout.tsx`: `cookies().get("cookie_consent")` ⇒ `<GoogleTagManager gtmId={consent==="accepted" ? domain.gtmId : null}>` (D9: 0 tags sin aceptar; el snippet GTM sigue intacto — `gtmId:null` ya era su contrato).
- **F2 idle timeout (@app-engineer)**: `hooks/useIdleTimeout.ts` env-driven (`NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES`, **default 0 = off, 0 listeners**; >0 ⇒ timer por actividad throttle 1s ⇒ `signOut({redirectTo:"/login?reason=idle"})`) montado vía `IdleTimeoutWrapper` en `app/(app)/layout` y `app/admin/layout`.
- **F4 términos end-to-end**: 9 ops nuevas — admin `GET/POST /api/admin/terms` (list con counts/creator; create draft 201), `PATCH [id]` (draft-only: 404 / **409 `ALREADY_PUBLISHED`**), `POST [id]/publish` (vigente único en tx, idempotente, audit `TERMS_VERSION_PUBLISHED`), `GET [id]/acceptances` (join users, paginado) con capability **`marketing.settings`** (D2, EDITOR excluido); user `GET terms/status` (graceful: TEMPORARY/sin versión/DB caída ⇒ false) + `POST terms/accept` (403 ≠ACTIVE, **400 `VERSION_NOT_CURRENT`** D8, idempotente sin audit duplicado, `TERMS_ACCEPTED` solo la primera); público `GET /api/public/terms/current` (s-maxage=300, degrada a `{version:null}` sin 500, D11).
- **F4 enforcement + UI**: `redirectIfTermsPending()` server-side en ambos layouts (D6: no bypasseable por JS; admin acepta sin bypass) + `postLoginPath` (claim `requiresTermsAcceptance`, solo true para ACTIVE); `/admin/config/terms` (tabla de versiones + dialog create/edit `<Textarea>` sin tiptap D10 + publish AlertDialog + aceptaciones paginadas) + nav "Términos" condicional a `marketing.settings`; página pública `/terminos-y-condiciones` (**slug reservado**; versión vigente + estado vacío) + **modal forzado** `terms-acceptance-modal.tsx` (sin X/backdrop-close, checkbox habilita botón ⇒ accept ⇒ `router.refresh()` — el jwt callback recalcula el claim y los redirects desaparecen).
- **0 DDL, 0 dependencias**: todo sobre `terms_versions`/`user_terms_acceptance` (migración 0001) vía las 10 queries ya landadas por @db-engineer; seed manual `pnpm run seed:terms` idempotente.

### Archivos Modificados

- **Nuevos**: `lib/auth/step-up.ts`, `lib/auth/terms-guard.ts`, `app/api/auth/step-up/verify/route.ts`, `app/api/admin/terms/route.ts`, `app/api/admin/terms/[id]/route.ts`, `app/api/admin/terms/[id]/publish/route.ts`, `app/api/admin/terms/[id]/acceptances/route.ts`, `app/api/user/terms/accept/route.ts`, `app/api/user/terms/status/route.ts`, `app/api/public/terms/current/route.ts`, `lib/analytics/consent.ts`, `lib/validations/terms.ts`, `hooks/useStepUp.ts`, `hooks/useIdleTimeout.ts`, `components/analytics/cookie-consent.tsx`, `components/auth/step-up-modal.tsx`, `components/auth/terms-acceptance-modal.tsx`, `components/auth/idle-timeout-wrapper.tsx`, `app/admin/config/terms/page.tsx`, `components/admin/terms/terms-table.tsx`, `components/admin/terms/terms-dialog.tsx`, `components/admin/terms/acceptances-dialog.tsx`, `app/(public)/terminos-y-condiciones/page.tsx`, `lib/api-docs/paths/admin-terms.ts`, `lib/api-docs/paths/user-terms.ts`, `lib/api-docs/paths/public-terms.ts`, `lib/api-docs/paths/auth-step-up.ts`, `lib/api-docs/schemas/terms.ts`, `scripts/seed-terms.ts`, `tests/unit/cookie-consent.test.tsx`, `tests/unit/use-idle-timeout.test.ts`, `tests/unit/use-step-up.test.ts`, `tests/unit/terms-validations.test.ts`, `tests/unit/step-up.test.ts`, `tests/unit/terms-guard.test.ts`, `tests/unit/post-login-terms.test.ts`, `tests/api/admin/terms-guard.spec.ts`, `tests/api/admin/terms-happy.spec.ts`, `tests/api/user/terms.spec.ts`, `tests/api/public/terms-current.spec.ts`, `tests/api/auth/step-up.spec.ts`, `tests/api/auth/step-up-happy.spec.ts`, `tests/e2e/terms-acceptance.spec.ts`, `tests/e2e/cookie-consent.spec.ts`
- **Editados**: `auth.ts` (+claims stepUpVerifiedAt/requiresTermsAcceptance), `types/next-auth.d.ts`, `lib/auth/post-login.ts` (+requiresTermsAcceptance), `lib/auth/schemas.ts` (+stepUpVerifySchema), `lib/audit/helpers.ts` (+auditStepUpVerified), `lib/rate-limit.ts` (+step-up), `lib/db/queries/terms.ts` (+getTermsVersionById/updateTermsVersion/getAcceptancesByVersion), `lib/auth/protected-routes.ts` (+11 entradas con flags stepUp/terms), `app/api/admin/users/[id]/role/route.ts` + `app/api/admin/users/[id]/status/route.ts` (+requireStepUp), `components/admin/users/user-actions.tsx` (modal step-up + retry), `app/(app)/layout.tsx` + `app/admin/layout.tsx` (redirect terms + idle wrapper + nav Términos), `app/(public)/layout.tsx` (gate GTM + banner), `lib/marketing/reserved-slugs.ts` (+terminos-y-condiciones), `lib/i18n/dictionaries/es.ts` + `lib/i18n/dictionaries/en.ts` (+cookieConsent/terms/stepUp), `lib/api-docs/spec.ts` (compose 9 ops), `package.json` (+seed:terms), `.env.example` (+NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES; STEP_UP_TTL_MINUTES ya estaba), `tests/e2e/admin-users.spec.ts` (test (b): completa el modal de step-up en el flujo rol/bloqueo)
- **Sin cambios (verificado)**: `lib/db/schema.ts`, `drizzle/**` (0 DDL — AC5), `lib/auth/role-utils.ts` (marketing.settings reusada, D2), `components/analytics/google-tag-manager.tsx` (gtmId null→0 tags ya era su contrato)

### Tests

- Unit (Jest): `cookie-consent.test.tsx` (read/write + banner accept/reject/sin X), `use-idle-timeout.test.ts` (off default, TTL, actividad reinicia, unmount), `use-step-up.test.ts` (200/400/red), `terms-validations.test.ts` (defaults clamps ≥1 campo uuid) + los de @auth-security: `step-up.test.ts`, `terms-guard.test.ts`, `post-login-terms.test.ts`.
- API (Playwright, skips ambientales sin DATABASE_URL/servidor): `tests/api/admin/terms-guard.spec.ts` (401 · 403 EDITOR ×5 ops · 400 Zod · 404 · 400 query), `tests/api/admin/terms-happy.spec.ts` (SQL real: status true → create → patch → publish → unicidad de vigente → 409 re-edit → publish idempotente → accept → status false → re-accept idempotente → acceptances con email → audits TERMS_ACCEPTED=1/TERMS_VERSION_PUBLISHED=1), `tests/api/user/terms.spec.ts` (401 ×2 · 400 Zod · 400 VERSION_NOT_CURRENT · 403 TEMPORARY · status TEMPORARY false), `tests/api/public/terms-current.spec.ts` (200 sin auth + cache + shape), `tests/api/auth/step-up.spec.ts` + `tests/api/auth/step-up-happy.spec.ts` (@auth-security: 401/400/403 + verify→cookie→retry 200+audit).
- E2E (Playwright): `terms-acceptance.spec.ts` (seed vía API admin → login → redirect server-side → modal forzado sin X con botón deshabilitado → checkbox → aceptar → `/dashboard` navegable + SQL 1 aceptación; cleanup hermético) y `cookie-consent.spec.ts` (sin decisión ⇒ 0 `<script>` GTM; Aceptar ⇒ snippet presente + cookie; Rechazar ⇒ 0 tags). `admin-users.spec.ts` test (b) actualizado: Select EDITOR ⇒ 403 STEP_UP_REQUIRED ⇒ modal ⇒ verificar ⇒ retry ⇒ toast + badge (el bloqueo va sin modal: el cookie ya es fresco).
- Regresión: `npx tsc --noEmit` 0 · `pnpm run lint` 0 errores · `pnpm run test:unit` 881 tests verdes (69 suites) · Playwright api+e2e sin fails (skips ambientales documentados).

### Variables de Entorno

- **Nueva**: `NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES=0` (0 = desactivado; minutos de inactividad antes del signOut automático en `(app)` y `/admin`).
- Ya existentes usadas: `STEP_UP_TTL_MINUTES` (default 5), `NEXT_PUBLIC_GTM_ID` (gate de consent).

### Pendientes consolidados (para @qa-release/@qa-fix)

- E2E/API con DB real (PG local `localhost:5433` o NeonDB): smoke de step-up verify en vivo + `terms-acceptance.spec.ts` + `admin-users.spec.ts` completo (skips ambientales hoy: sin DATABASE_URL ni servidor).
- Evolución pendiente de step-up: considerar `step_up_actions` en `session_config` si crecen las acciones sensibles (D1/YAGNI ratificado).
- Contenido de términos ES-only (render rich-text/markdown out of scope, D10).


## ✨ Fase M — Back-office completo: users CRUD + audit viewer + change-password — 2026-11-01

> status: released
> release: v0.2
> date: 2026-11-01
> change_id: 2026-11-01-admin-backoffice
> module: admin
> tags: [admin, auth, users, audit, api, ui]

### Problema

El skeleton no tenía back-office de usuarios: cero endpoints de gestión (`/api/admin/users` no existía), cero visor de auditoría (audit_logs se escribía pero nadie lo leía) y el claim `mustChange` del funnel post-login era un no-op — `/change-password` ni siquiera tenía página ni endpoint. Un admin no podía crear usuarios, asignar roles, bloquear cuentas ni revisar qué se había auditado; un usuario TEMPORARY con email verificado no tenía cómo completar su primer login con una contraseña propia.

### Solución Implementada

- **Claim derivado (D1, hecho por @auth-security)**: `mustChangePassword = status === 'TEMPORARY' && emailVerifiedAt != null`, recalculado en cada request por el `jwt` callback (que ya relee la DB) — cero migraciones, sesiones vivas se corrigen solas. `lib/auth/must-change.ts` (helper puro testable).
- **7 endpoints nuevos (D12)**: `GET/POST /api/admin/users` (list paginado con filtros search/role/status + create 201 con `temporaryPassword` SOLO en esa respuesta, 409 `EMAIL_TAKEN` case-insensitive), `GET /api/admin/users/[id]` (404 defensivo para uuid malformado), `PATCH .../role` (orden estricto 404 → canAssignRole → 409 `SELF_DEMOTE` → 409 `LAST_SUPER_ADMIN`; O2: null→404), `PATCH .../status` (input `["ACTIVE","LOCKED"]` sin TEMPORARY; 409 `SELF_LOCK`/`LAST_SUPER_ADMIN`; D9: el lock surte efecto en el siguiente request sin tocar `sessions`), `GET /api/admin/audit` (filtros actorId/action/from/to, **cero mutaciones**), `POST /api/user/change-password` (guard `validatePasswordChange`: exige password actual — D7 —; TEMPORARY → ACTIVE post-commit — D2 —; audit `auditChangePassword`). Audit vía wrappers existentes `auditUserCreated`/`auditUserUpdated(field,from,to)` (§3.3, sin inventar `auditRoleChanged`).
- **Fix O1 (design-review)**: `generateTemporaryPassword` ahora regenera hasta cumplir el triplet mayúscula/minúscula/dígito de `passwordSchema` (máx. 10 intentos, throw defensivo) — antes un ~6.3% de temporales recibían 400 de validación en el login (bloqueante del E2E).
- **Join aditivo O4**: `listAuditLogs` hace `leftJoin users` → `actorEmail` en la respuesta (sin migración): el visor muestra el email del actor en vez de un UUID opaco.
- **Validations reescritas**: `lib/validations/user.ts` (4 roles, sin phone/status/failedAttempts en create, `userAdminUpdateSchema` eliminado — cero consumidores) + `lib/validations/audit.ts` (Zod coerce date → fechas inválidas = 400, nunca crash).
- **UI admin**: `/admin/users` (server `validateAdmin('users.manage')` + fetch inicial real; `users-table.tsx` con filtros rol/estado por URL + A12 re-mount por key, `create-user-dialog.tsx` muestra el temporal UNA vez con Copy + aviso "no volverá a mostrarse", `user-actions.tsx` Select de rol + lock/unlock con AlertDialog, 409 → Sonner con mensaje del código), `/admin/audit` (`validateAdmin('audit.view')`; `audit-table.tsx` solo lectura, filtros action, metadata JSON colapsable con `<details>` nativo), nav condicional D11 en `app/admin/layout.tsx` (links Usuarios/Auditoría solo con `users.manage`/`audit.view`).
- **UI change-password (D10)**: `app/(public)/change-password/` (chrome público, igual que /login) + `change-password-form.tsx` (3 campos, helper text "contraseña temporal del administrador"; éxito → sesión fresca + `postLoginPath` — claim stale resuelto §9). Namespace `changePassword` en dictionaries es+en (paridad). `change-password` añadido a reserved-slugs.
- **API docs**: 7 ops (D12) — `lib/api-docs/paths/admin-users.ts` (5) + `lib/api-docs/paths/admin-audit.ts` (1) + `lib/api-docs/paths/user-change-password.ts` (1) + `lib/api-docs/schemas/users.ts` + `lib/api-docs/schemas/audit.ts`, compose en `lib/api-docs/spec.ts`; resend-code doc corregido (D5: sin 404).

### Archivos Modificados

- **Nuevos**: `app/api/admin/users/route.ts`, `app/api/admin/users/[id]/route.ts`, `app/api/admin/users/[id]/role/route.ts`, `app/api/admin/users/[id]/status/route.ts`, `app/api/admin/audit/route.ts`, `app/api/user/change-password/route.ts`, `lib/validations/audit.ts`, `app/admin/users/page.tsx`, `app/admin/audit/page.tsx`, `app/(public)/change-password/page.tsx`, `components/admin/users/users-table.tsx`, `components/admin/users/create-user-dialog.tsx`, `components/admin/users/user-actions.tsx`, `components/admin/audit/audit-table.tsx`, `components/auth/change-password-form.tsx`, `lib/api-docs/paths/admin-users.ts`, `lib/api-docs/paths/admin-audit.ts`, `lib/api-docs/paths/user-change-password.ts`, `lib/api-docs/schemas/users.ts`, `lib/api-docs/schemas/audit.ts`, `tests/unit/validations-user.test.ts`, `tests/unit/validations-audit.test.ts`, `tests/api/admin/users/guard.spec.ts`, `tests/api/admin/users/users-happy.spec.ts`, `tests/api/admin/audit/guard.spec.ts`, `tests/api/admin/audit/audit-happy.spec.ts`, `tests/api/user/change-password.spec.ts`, `tests/api/auth/register-happy.spec.ts`, `tests/api/auth/verify-email-happy.spec.ts`, `tests/api/auth/resend-code-happy.spec.ts`, `tests/api/auth/forgot-password-happy.spec.ts`, `tests/api/auth/reset-password-happy.spec.ts`, `tests/api/auth/logout-happy.spec.ts`, `tests/e2e/admin-users.spec.ts`, `tests/e2e/change-password.spec.ts`
- **Editados**: `lib/auth/password.ts` (fix O1 triplet), `lib/validations/user.ts` (reescrito), `lib/db/queries/audit.ts` (join aditivo actorEmail — O4), `lib/api-docs/spec.ts` (compose 7 ops + fix resend-code), `app/admin/layout.tsx` (nav condicional D11), `lib/i18n/dictionaries/es.ts` + `en.ts` (+`changePassword.*`), `lib/marketing/reserved-slugs.ts` (+change-password), `tests/unit/password-temp.test.ts` (triplet O1), `tests/unit/db/audit-queries.test.ts` (mock leftJoin + actorEmail), `FEATURES.md`, `ARCHITECTURE.md`
- **Sin cambios (verificado)**: `lib/db/schema.ts`, `drizzle/**` (0 DDL — AC5), `lib/auth/role-utils.ts`, `lib/auth/admin-guard.ts` (validatePasswordChange ya existía del Paso 2), `lib/audit/helpers.ts` (wrappers ya existían), `lib/db/queries/users.ts` (ya expandido por @db-engineer), `app/api/auth/resend-code|forgot-password` (fixes D5/D6 ya aplicados por @auth-security), `components/auth/login-form.tsx` (el wiring postLoginPath ya usaba `session.user.mustChange`), `.env.example` (**sin variables nuevas**), `package.json`

### Tests

- Unit (Jest): `tests/unit/validations-user.test.ts` (17: enums 4 roles, default USER, sin phone/status, clamps), `tests/unit/validations-audit.test.ts` (9: defaults, clamps, uuid, fechas inválidas → safeParse fail), `tests/unit/password-temp.test.ts` (+1 test O1: 300 generaciones siempre cumplen passwordSchema), `tests/unit/db/audit-queries.test.ts` (actualizado: mock leftJoin + actorEmail).
- API (Playwright, skips ambientales): `tests/api/admin/users/guard.spec.ts` (401 + 403 USER/EDITOR/ADMIN × 4 rutas), `tests/api/admin/users/users-happy.spec.ts` (SQL real: create 201 + temp 1 vez + triplet → list → get → role 200 + audit → 409 SELF_DEMOTE → democión 2º SA → 409 SELF_LOCK → lock/unlock → 400 TEMPORARY → 404s → 409 EMAIL_TAKEN), `tests/api/admin/audit/guard.spec.ts` (401/403 + cero mutaciones), `tests/api/admin/audit/audit-happy.spec.ts` (logs reales + actorEmail + filtros action/actor/from/to + 400s Zod), `tests/api/user/change-password.spec.ts` (guard 401/403 LOCKED/403 TEMPORARY-sin-claim + happy: TEMPORARY+verificado → change → ACTIVE en DB + audit + 400s).
- **Deuda A11 saldada**: 6 happy-paths auth con SQL real PG local — `register`, `verify-email`, `resend-code`, `forgot-password`, `reset-password`, `logout` (+`signin` ya existente = 7).
- E2E (Playwright): `admin-users.spec.ts` (sin sesión → login; SUPER_ADMIN crear→temp visible→rol→lock con verificación SQL; ADMIN → redirect dashboard), `change-password.spec.ts` (sin sesión → login; TEMPORARY+verificado → login UI → /change-password → change → /dashboard + ACTIVE en DB; 400 incorrecta se queda en la página).
- Regresión: `npx tsc --noEmit` 0 · `pnpm run lint` 0 errores · `pnpm run test:unit` 811 tests verdes (62 suites) · Playwright api+e2e sin fails (skips ambientales documentados).

### Variables de Entorno

Ninguna nueva. Los happy-paths API/E2E usan `DATABASE_URL` opcional (PG local `qa:qa@localhost:5433/skeleton` o NeonDB); sin ella skipean gracefully.

### Notas de alcance

- Sin DELETE de usuarios (D4): la forma operativa de baja es `status='LOCKED'`; la UI no muestra botón de borrar.
- `forgot-password`/`reset-password` siguen teniendo el contrato destructivo 3-campos de Fase L (out-of-scope del paquete).
- Las ramas 409 `LAST_SUPER_ADMIN` son inalcanzables vía API con el guard `users.manage` (SUPER_ADMIN-only: el actor siempre cuenta en `countSuperAdmins`) — cubiertas como ramas puras en `role-utils-fase-m.test.ts`.

## ✨ Fase L — UI de auth completa + postLogin + signOut + gates honestos — 2026-11-01

> status: released
> release: v0.2
> date: 2026-11-01
> change_id: 2026-11-01-auth-ui
> module: auth
> tags: [auth, ui, i18n, harness, e2e]

### Problema

El skeleton tenía los 8 endpoints auth shippeados pero **cero UI que los consumiera**: `/login` y `/register` eran placeholders estáticos, y `verify-email`, `forgot-password` y `reset-password` ni siquiera tenían página. No había forma de registrarse, verificar el email, recuperar/resetear la contraseña ni cerrar sesión desde la UI (0 consumidores de `/api/auth/logout`). Además, los harness gates `api_tests`/`e2e_tests` eran dishonestos: `severity:"warning"` sin `pipefail`, un test roto no los hacía fallar — y 6 tests E2E preexistentes (`marketing-public` ×5, `notifications` ×1) hubieran fallado con `ERR_CONNECTION_REFUSED` sin server si el exit code fuera real.

### Solución Implementada

- **Funnel post-login (D6)**: `lib/auth/post-login.ts` — `postLoginPath` puro y client-safe: LOCKED→`/` (defensivo), `mustChange`→`/change-password` (no-op documentado `@future Fase M` — el claim no existe en la sesión todavía), TEMPORARY→`/verify-email?email=…` (encodeURIComponent), ACTIVE+`admin.access`→`/admin` (vía `hasCapability`, nunca `role === '...'`), resto→`/dashboard`. Las 5 páginas auth con sesión existente redirigen por el mismo funnel.
- **UI de auth (D1/D2/D3)**: `components/auth/` con `login-form` (`signIn("credentials",{redirect:false})` → sesión → funnel; error siempre genérico sin diagnosticar — `authorize()` returns null para pass mala/user inexistente/LOCKED), `register-form` (usa `registerSchema` de lib, client más estricto que el route — O4; 429 consume Retry-After de body **y** header — O1), `verify-email-form` (props `{email,isNew}`; `?new=1` = register no emite OTP → estado "sent" con CTA resend sin auto-dispatch; cooldown 60 s como estado+`useEffect` interval sin hook nuevo; resend consume SOLO `data.message`, nunca `data.code` de dev — O3), `forgot-password-form` (3 campos — contrato REAL destructivo en 1 request del route, D1; éxito → **siempre** copy genérica anti-enumeración → redirect con el email local parseado — O5) y `reset-password-form` (2 pasos: `verify-reset-code` → `reset-password` + CTA resend con cooldown, D2). `auth-api-errors.ts` — `mapAuthApiError` puro (status/código → clave de dictionary; copy vive en es/en, no literals) + `authErrorMessage` (429 con Retry-After, 403 `ACCOUNT_LOCKED`, 400 inline del server, 404/500 genérico).
- **Páginas**: `/login` y `/register` reemplazan placeholders; `/verify-email`, `/forgot-password` y `/reset-password` son nuevas (server components: `auth()` → sesión → funnel; `searchParams` Promise de Next 16 saneado con `emailSchema` — inválido → form sin precarga). `lib/marketing/reserved-slugs.ts` += `verify-email`, `forgot-password`, `reset-password` (defensivo contra el CMS).
- **signOut (D4)**: `sign-out-button.tsx` = 2 pasos — `POST /api/auth/logout` best-effort (la route borra sesión DB + audit y necesita la cookie JWT viva) → `signOut({redirectTo:"/"})` (limpia cookies). Montado en `app/admin/layout.tsx` (con `ml-auto` — O1, el header no tiene justify-between) y en `components/layout/header-with-notifications.tsx` (área privada).
- **i18n**: namespace `auth` de los dictionaries expandido de placeholders a copy real (`login.*`, `register.*`, `verify.*`, `forgot.*`, `reset.*`, `signOut.*`, `errors.*`); parity es↔en automática vía `dictionaries-parity.test.ts`.
- **Gates honestos (D5)**: `lib/modules/harness/gates.js` — `api_tests`/`e2e_tests` con `bash -c 'set -o pipefail; …'` (el exit real de Playwright no se pierde en el pipe a tail), `severity:"error"` (un test roto detiene el checklist), sin `optional` y `timeout:300_000` (default 120 s no cubre una suite Playwright). CI (`ci.yml`) jamás invoca `--api`/`--e2e` como gate → el flip no afecta CI. `marketing-public.spec.ts` (5 tests) y `notifications.spec.ts` reciben el `test.skip(!(await serverUp()))` que ya usaban los otros 9 specs → **0 tests fallando sin server** = gates verdes por skips ambientales, no por exit forzado. Anti-regresión: `tests/unit/harness-gates.test.ts` assertúa pipefail+severity+timeout en el registry.

### Archivos Modificados

- **Nuevos**: `lib/auth/post-login.ts`, `components/auth/auth-api-errors.ts`, `components/auth/login-form.tsx`, `components/auth/register-form.tsx`, `components/auth/verify-email-form.tsx`, `components/auth/forgot-password-form.tsx`, `components/auth/reset-password-form.tsx`, `components/auth/sign-out-button.tsx`, `app/(public)/verify-email/page.tsx`, `app/(public)/forgot-password/page.tsx`, `app/(public)/reset-password/page.tsx`, `tests/unit/post-login.test.ts`, `tests/unit/harness-gates.test.ts`, `tests/e2e/auth-login.spec.ts`
- **Editados**: `lib/auth/schemas.ts` (+`forgotPasswordSchema` — único schema faltante, espejo del route inline; los 5 existentes intactos), `app/(public)/login/page.tsx`, `app/(public)/register/page.tsx`, `app/admin/layout.tsx`, `components/layout/header-with-notifications.tsx`, `lib/i18n/dictionaries/es.ts`, `lib/i18n/dictionaries/en.ts`, `lib/modules/harness/gates.js`, `lib/marketing/reserved-slugs.ts`, `tests/e2e/marketing-public.spec.ts` (+serverUp skip), `tests/e2e/notifications.spec.ts` (+serverUp skip), `FEATURES.md`, `ARCHITECTURE.md`
- **Sin cambios (verificado)**: `app/api/**` (0 endpoints tocados/creados), `auth.ts`, `lib/auth/role-utils.ts`, `lib/auth/admin-guard.ts`, `lib/auth/protected-routes.ts`, `lib/api-docs/spec.ts` (0 endpoints nuevos), `playwright.config.ts`, `.github/workflows/*`, `drizzle/**`, `.env.example` (**sin variables nuevas**)

### Tests

- Unit (Jest): `tests/unit/post-login.test.ts` (8 tests: 5 caminos + TEMPORARY sin email + precedencia `mustChange`>TEMPORARY + sesión vacía) y `tests/unit/harness-gates.test.ts` (9 tests anti-regresión del registry: pipefail + severity error + sin optional + timeout 300 s + flags CLI).
- E2E (Playwright): `tests/e2e/auth-login.spec.ts` (sin sesión → form visible; happy-path login **vía UI real** fill+submit → `/dashboard` → signOut → `/`), skips ambientales `serverUp` + `DATABASE_URL`. Specs parcheados: `marketing-public.spec.ts` y `notifications.spec.ts` ahora skipean sin server (6 tests que fallarían con `ERR_CONNECTION_REFUSED`).
- Regresión: `npx tsc --noEmit` 0 · `pnpm run lint` 0 errores · `pnpm run test:unit` verde · harness `--typecheck --lint --tests --features --env-vars --api-integration` sin fallas · `--e2e` sin server → verde por skips (demostración de gates honestos).

### Notas de alcance

- **Endpoints intactos**: los 8 routes auth existentes no cambian; la UI consume sus shapes reales (incluye el mismatch documentado forgot-password = 3 campos destructivos, D1).
- **Hallazgos pre-existentes candidatos a Fase M** (no fix aquí): `resend-code` responde 404 en email inexistente (enumeración vía rate-limited endpoint); claim `mustChange`/`/change-password` (no-op D6); deuda de API tests de los 7 endpoints auth sin cobertura (solo `signin` tiene).
- **Smoke visual manual pendiente de @qa-release** con server + `qa-j-pg:5433/skeleton` (register→verify→login→dashboard→logout); demo del gate bloqueante (spec rota temporal → `--e2e` fail → revert) también es de @qa-release.

## ✨ Fase K — i18n público es+en (traducciones de contenido) — 2026-10-31

> status: released
> release: v0.2
> date: 2026-10-31
> change_id: 2026-10-31-i18n
> module: marketing
> tags: [i18n, seo, db, ui, api]

### Problema

El sitio público estaba 100% en español: no había forma de servir una variante en inglés de home, páginas CMS, blog, tienda ni chrome (header/footer), ni de traducir títulos/SEO desde el admin. Se necesitaba un i18n total es+en sin duplicar contenido ni romper el camino ES: misma URL por slug, locale resuelto solo por prefijo `/en/*`, y una tabla genérica de traducciones editable desde el back-office con invalidación de caché dirigida por locale.

### Solución Implementada

- **Base + proxy (W1a/W2)**: `lib/i18n/config.ts` (LOCALES/es default/TARGET_LOCALES/`x-locale`, puro y client-safe, D1) y `lib/i18n/entity-fields.ts` (registry de las 6 entity types traducibles: page, section, post, product, category, settings — D9 — con capability por tipo y `canTranslateField` anti prototype-pollution). `proxy.ts` en raíz con matcher exacto `["/en", "/en/:path*"]` que reescribe al route ES existente y **sobrescribe** el header `x-locale` (spoof neutralizado); sin cookies, sin redirects, sin lógica de auth. `lib/i18n/paths.ts` (detectLocale/strip/localizePath/toggleLocaleHref/resolveProxyRewrite), `lib/i18n/server.ts` (`getLocale()` lee `headers()` solo en callers — D2), `lib/i18n/dictionaries/es.ts` + `lib/i18n/dictionaries/en.ts` + `lib/i18n/dictionaries/index.ts` (strings reales del skeleton, parity de claves exigida por test), `lib/i18n/locale-context.tsx` (LocaleProvider + useLocale), `lib/i18n/seo.ts` (localizedAlternates con x-default→es + ogLocale), `lib/i18n/with-translations.ts` (merge por hoja, anti prototype-pollution) y `lib/i18n/source-resolver.ts` (source de campos ES reutilizando las queries existentes).
- **DB (W1b)**: tabla `content_translations` al EOF de `lib/db/schema.ts` (polimórfica sin FK: `entity_type`+`entity_id` text+`field`+`locale` con UNIQUE 4 — `content_translations_unique_idx`; `es` nunca se escribe), migración `drizzle/0009_chunky_roland_deschain.sql` **generada solo vía `pnpm run db:generate`**; queries puras en `lib/db/queries/translations.ts` (getTranslationsFor/upsertTranslations con `excluded.value`/deleteTranslation/listTranslationsForEntity) y 8 schemas Zod en `lib/validations/translations.ts` (contract first).
- **Caché por locale (W3)**: `lib/marketing/cache.ts` con `locale` opcional default `'es'` en getPage/Posts/Products/Navigation (firmas retrocompatibles — 22 call-sites intactos), key con locale, **tags duales** `[base, base:locale]` (los tags base siguen load-bearing para los handlers admin), helpers `localizePageData`/`localizeRows`/`localizeSettingsMap` con guard `es` (el camino ES jamás consulta traducciones — D4/AC4) y `localeTag`/`pageTag(slug, locale)`. `lib/i18n/invalidation.ts` (`tagsForTranslation`) devuelve SOLO el tag del locale mutado desde el admin de traducciones (D7/AC5). Dif cero verificado en lo protegido: `getCachedPublishedPages`, `pagesAll`, `getCachedSettings`, `getCachedGallery`, sitemap, domain-settings, draft resolver.
- **Chrome + páginas públicas + SEO (W4)**: `app/layout.tsx` con `html lang={locale}` + generateMetadata ogLocale; `app/(public)/layout.tsx` con LocaleProvider + links localizados + `getCachedNavigation(locale)`; header/footer/nav con copy vía dictionary (ES byte-idéntico — AC1) y `components/layout/locale-switcher.tsx` montado en el footer (ES|EN preserva path/search/hash, oculto en `/preview`); home, `[slug]`, blog y shop leen `getCached*` con locale y emiten `localizedAlternates` (hreflang ES/EN/x-default); app/(public)/not-found.tsx (movido) 404 localizado; login/register/block-states/contact-form con dictionary. `lib/marketing/sitemap-builder.ts` con `buildSitemap(…, opts?: { alternates? })` retrocompat y `app/sitemap.ts` duplicando `/en/*` con alternates (conservando `getCachedPublishedPages`).
- **Admin de traducciones (W5)**: `app/admin/translations/page.tsx` (`validateAdmin('marketing.content')` + selección en URL `?type=&id=`), picker `components/admin/translations/entity-selector.tsx` y panel `components/admin/translations/translations-panel.tsx` (source ES solo lectura + input EN + guardar/eliminar con Sonner); endpoints `app/api/admin/translations/route.ts` (GET/PUT/DELETE con **guard dinámico `capabilityForEntity` antes de parse** — `settings` exige `marketing.settings` — audit por bulk y revalidación SOLO del locale mutado) y `app/api/admin/translations/entities/route.ts` (GET entities); nav "Traducciones" en `app/admin/layout.tsx`; api-docs `lib/api-docs/paths/admin-translations.ts` composeado en `lib/api-docs/spec.ts` y 4 entradas en `lib/auth/protected-routes.ts`.
- **Seed genérico (W6)**: `scripts/seed-i18n-en.ts` recorre las 6 entity types vía `listEntities`+`getSourceFields` y escribe filas EN con marcador neutro `[EN] <fuente ES>` — **cero copy propietario en el archivo** — con `buildRows` puro (valida registry, omite no-ops y fuentes no-string), skip de campos ya existentes (no pisa revisiones humanas), upsert idempotente por la UNIQUE 4 y aviso "pendiente revisión humana"; script manual vía `pnpm run seed:i18n` (no se engancha a build).
- **Switcher con navegación de documento (W6, fix descubierto por el E2E)**: `components/layout/locale-switcher.tsx` renderiza anclas `<a>` reales en lugar de `next/link`. La navegación soft `next/link` hacia `/en` (cuyo rewrite tiene árbol de ruta idéntico al de `/`) recibe de Next 16 un **flight vacío** y el contenido quedaba en el locale anterior hasta un reload; la navegación de documento completo garantiza que `/en` se sirva con `x-locale` y el diccionario EN (AC2). Sigue funcionando sin JS y preserva path/search/hash.

### Archivos Modificados

- **Nuevos**: `lib/i18n/config.ts`, `lib/i18n/entity-fields.ts`, `lib/i18n/paths.ts`, `lib/i18n/server.ts`, `lib/i18n/dictionaries/es.ts`, `lib/i18n/dictionaries/en.ts`, `lib/i18n/dictionaries/index.ts`, `lib/i18n/locale-context.tsx`, `lib/i18n/seo.ts`, `lib/i18n/with-translations.ts`, `lib/i18n/source-resolver.ts`, `lib/i18n/invalidation.ts`, `proxy.ts`, `components/layout/locale-switcher.tsx`, `lib/db/queries/translations.ts`, `lib/validations/translations.ts`, `drizzle/0009_chunky_roland_deschain.sql`, `drizzle/meta/0009_snapshot.json`, app/(public)/not-found.tsx (movido), `app/admin/translations/page.tsx`, `components/admin/translations/entity-selector.tsx`, `components/admin/translations/translations-panel.tsx`, `app/api/admin/translations/route.ts`, `app/api/admin/translations/entities/route.ts`, `lib/api-docs/paths/admin-translations.ts`, `scripts/seed-i18n-en.ts`
- **Editados**: `lib/db/schema.ts` (content_translations al EOF), `drizzle/meta/_journal.json` (idx 9, solo vía db:generate), `lib/marketing/cache.ts`, `package.json` (`seed:i18n`), `app/layout.tsx`, `app/(public)/layout.tsx`, `components/layout/header.tsx`, `components/layout/footer.tsx`, `app/(public)/page.tsx`, `app/(public)/[slug]/page.tsx`, `app/(public)/blog/page.tsx`, `app/(public)/blog/[slug]/page.tsx`, `app/(public)/shop/page.tsx`, `app/(public)/shop/[slug]/page.tsx`, `app/(public)/login/page.tsx`, `app/(public)/register/page.tsx`, `components/marketing/block-states.tsx`, `components/marketing/blocks/contact-form.tsx`, `lib/marketing/sitemap-builder.ts`, `app/sitemap.ts`, `app/admin/layout.tsx`, `lib/api-docs/spec.ts`, `lib/auth/protected-routes.ts`, `FEATURES.md`, `ARCHITECTURE.md`
- **Sin cambios explícitos (diff cero)**: `app/robots.ts` y `lib/marketing/domain-settings.ts` (D10), `lib/marketing/reserved-slugs.ts`, `components/marketing/blocks/gallery.tsx`, `components/marketing/blocks/gallery-carousel.tsx`, `components/admin/marketing/section-type-forms`, draft resolver (`lib/marketing/draft-resolver.ts`) y `app/preview/[id]/page.tsx` (D8: preview solo ES), `components/layout/header-with-notifications.tsx`, chrome de `app/(app)` y `app/admin`, `.env.example` (**sin variables nuevas — D10**)
- **Tests nuevos**: `tests/unit/i18n/paths.test.ts`, `tests/unit/i18n/proxy-rules.test.ts`, `tests/unit/i18n/seo.test.ts`, `tests/unit/i18n/dictionaries-parity.test.ts`, `tests/unit/i18n/with-translations.test.ts`, `tests/unit/i18n/translations-schema.test.ts`, `tests/unit/i18n/invalidation.test.ts`, `tests/unit/i18n/seed-i18n-en.test.ts`, `tests/unit/db/content-translations-schema.test.ts`, `tests/unit/db/translations-queries.test.ts`, `tests/api/admin/translations.spec.ts`, `tests/api/admin/translations-happy.spec.ts`, `tests/e2e/admin-translations.spec.ts`, `tests/e2e/i18n-public.spec.ts`
- **Tests editados**: `tests/unit/marketing/cache.test.ts` (keys/tags ES+EN, duales, guard `es`, protegidos intactos), `tests/unit/marketing/sitemap.test.ts` (+ entradas duales/alternates, conserva O2 limit=500)

### Tests

- Unit (Jest): 723 tests verdes — 8 suites nuevas de `tests/unit/i18n/` (paths/proxy con spoof/seo/dictionaries parity/with-translations pollution/schema), `tests/unit/db/content-translations-schema.test.ts` (shape + índices), `tests/unit/db/translations-queries.test.ts` (queries con db mockeada), `tests/unit/i18n/invalidation.test.ts` (tags POR LOCALE de las 6 entity types, sin tag base, entidades no resolubles → `[]`) y `tests/unit/i18n/seed-i18n-en.test.ts` (`buildRows` puro para las 6 tipos: marcador, no-ops, missing, field no traducible, anti prototype-pollution, determinismo); suites editadas de cache y sitemap.
- API (Playwright, SQL real contra NeonDB): `tests/api/admin/translations.spec.ts` (401 ×5 con guard dinámico antes de parse, 403 USER, 403 EDITOR en `settings` vs 200 en `page`, 400 Zod incl. `__proto__`, 404) y `tests/api/admin/translations-happy.spec.ts` (entities+detalle → PUT → idempotencia → GET → DELETE → 404; 400 sin filas fantasma).
- E2E (Playwright): `tests/e2e/admin-translations.spec.ts` (redirect sin sesión + flujo ADMIN completo de pick→traducir→guardar→eliminar) y `tests/e2e/i18n-public.spec.ts` (AC2: switcher ES→EN navega a `/en`, `html lang="en"`, copy EN del diccionario visible, hrefs localizados, vuelta a ES; AC1 `/` en español; `/en/blog` sirve contenido) con skips ambientales documentados (server + proxy; corre de verdad con server de producción y PG local, patrón W5).
- Regresión: `npx tsc --noEmit` 0 · `pnpm run lint` 0 errores · harness gates `--typecheck --lint --tests --features --env-vars --api-integration --migrations --snapshot` en verde.

### Notas de alcance (§0.1 del technical-design)

- **forgot-password / verify-email sin UI en el skeleton**: solo existen rutas API (`app/api/auth/forgot-password`, `app/api/auth/verify-email`, etc.), no hay páginas/formularios que traducir → crearlos sería inventar UI nueva (out-of-scope). `login`/`register` son placeholders y SÍ se localizaron (ES byte-idéntico).

### Pendientes de DB

- Migración `drizzle/0009_chunky_roland_deschain.sql` **aplicada y verificada solo en el PG local de QA** (`qa-j-pg:5433/skeleton`: 7 columnas + 2 índices + `drizzle.__drizzle_migrations` = 10); **pendiente de apply en Neon** (convención sin DATABASE_URL): ejecutar `DATABASE_URL="..." pnpm run db:migrate` y verificar `SELECT column_name FROM information_schema.columns WHERE table_name = 'content_translations' AND column_name = 'value'`. Hasta entonces los specs API/E2E que tocan la tabla se saltan limpio (skip ambiental documentado).

## ✨ Fase J — Borradores versionados del CMS — 2026-10-31

> status: released
> release: v0.2
> date: 2026-10-31
> change_id: 2026-10-31-drafts-cms
> module: marketing
> tags: [cms, drafts, db, api, ui]

### Problema

Editar una página publicada mutaba `marketing_sections` directo: cualquier guardado se volvía visible de inmediato en el sitio público, sin forma de preparar cambios sin publicarlos ni de descartarlos. Se necesitaba un borrador por página con publicación explícita y atómica (publish/discard), sin romper los contratos existentes del CMS.

### Solución Implementada

- **DB (C1, @db-engineer)**: tabla espejo `marketing_section_drafts` (id-equality: la fila draft reutiliza el uuid live como `id` y lo guarda en `section_id` FK→marketing_sections SET NULL; `marketing_sections` queda INTACTA) + columna `marketing_pages.draft_started_at` (distingue "borrador vacío" de "sin borrador"); migración `drizzle/0008_fluffy_maddog.sql` expand-only **sin apply** (convención sin DATABASE_URL); 11 queries puras en `lib/db/queries/marketing/drafts.ts` (hasDraft/initDraftFromLive/list/get/upsert/delete/reorder/belong/clear/promote/discard — `promoteDraft` en UNA tx con `FOR UPDATE`, uuids live preservados); `updatePage(id, data, tx?)`.
- **Resolver (A)**: `lib/marketing/draft-resolver.ts` — `resolveSectionsTarget` (draft→live byte-igual; published sin borrador→live+autoInit; published con borrador→draft) + `runDraftMutation` (live puro sin tx; auto-init/draft en UNA tx) + `auditDraftAutoCreate` post-commit (entidad `marketing_page_draft`, nunca lanza). **O1 aplicado**: el auto-init lockea la página `FOR UPDATE` como PRIMERA statement de la tx (orden estricto página→drafts→sections, anti-deadlock vs publish concurrente).
- **Handlers draft-aware (B)**: POST/PUT de `pages/id/sections` y PATCH/DELETE de `pages/id/sections/sectionId` envueltos en `runDraftMutation` (PUT valida ids contra la tabla ACTIVA; PATCH/DELETE con 404 scope de página sobre el borrador); regla única de revalidación (`draft === false` ⇔ revalida); audit existente + metadata aditiva `{ draft: true }`; flag `draft: true` aditivo en respuestas (byte-igual sin borrador). `GET /api/admin/marketing/pages/id` devuelve `hasDraft` y, con borrador activo, las filas draft en `sections` (O2/O3 — explicitado en api-docs). `PATCH /api/admin/marketing/pages/id` al despublicar con borrador ejecuta `clearDraft` en la MISMA tx (audit `discard_on_unpublish`).
- **Endpoints nuevos (B)**: `POST /api/admin/marketing/pages/id/draft/publish` (`guardAdmin` con `marketing.content` → `promoteDraft` idempotente sin 409 — FOR UPDATE serializa — respuesta con `promoted`+`stats`; audit `marketing_page_draft` UPDATE y revalidación SOLO si `promoted` y post-commit) y `POST /api/admin/marketing/pages/id/draft/discard` (mismo guard; `discardDraft` idempotente; audit DELETE post-commit solo si descartó; **cero revalidación** — la pública nunca cambió).
- **UI (C)**: `page-editor.tsx` — banner amber "Tienes un borrador sin publicar" (solo published+hasDraft) con "Publicar borrador" y "Descartar" (AlertDialog de confirmación, Sonner, `draftBusy`); `setHasDraft(true)` en cada persist sobre página published (auto-init reflejado sin poll). El server component del editor (`app/admin/marketing/pages/[id]/page.tsx`) swappea secciones a draft cuando hay borrador (O2) y pasa `hasDraft`. `app/preview/[id]/page.tsx` draft-aware: query post-guards, badge sticky "Borrador — no publicado" (distinto de "Borrador" de status draft) y render de las filas draft.
- **api-docs (C)**: 2 paths nuevos (publish/discard: 200/401/403/404) + schemas `DraftPublishResponse`/`DraftDiscardResponse` + `hasDraft` en `PageWithSections` + descripciones draft-aware en las ops de secciones (O3: `sections` son las filas draft cuando `hasDraft`).

### Archivos Modificados

- **Nuevos**: `lib/marketing/draft-resolver.ts`, `lib/db/queries/marketing/drafts.ts`, `app/api/admin/marketing/pages/[id]/draft/publish/route.ts`, `app/api/admin/marketing/pages/[id]/draft/discard/route.ts`, `drizzle/0008_fluffy_maddog.sql`, `drizzle/meta/0008_snapshot.json`
- **Editados**: `lib/db/schema.ts` (tabla + columna + relations), `lib/db/queries/marketing/pages.ts` (tx opcional), `lib/db/queries/marketing/index.ts`, `app/api/admin/marketing/pages/[id]/route.ts`, `app/api/admin/marketing/pages/[id]/sections/route.ts`, `app/api/admin/marketing/pages/[id]/sections/[sectionId]/route.ts`, `app/admin/marketing/pages/[id]/page.tsx`, `components/admin/marketing/page-editor.tsx`, `app/preview/[id]/page.tsx`, `lib/api-docs/paths/admin-marketing.ts`, `lib/api-docs/schemas/marketing.ts`, `lib/auth/protected-routes.ts`, `drizzle/meta/_journal.json`, `FEATURES.md`, `ARCHITECTURE.md`
- **Sin cambios explícitos**: `listPublishedPages`/`getCachedPublishedPages` (regresión cavour prohibida — sitemap/[slug]/home los necesitan), enum `marketing_block_type`/block types (drift guard intacto), dependencias, `next.config.mjs`

### Tests

- Unit: `tests/unit/draft-resolver.test.ts` (modos, `draft === false` ⇔ revalida, O1 lock primero, auditDraftAutoCreate post-commit que nunca lanza) + `tests/unit/db/marketing-drafts.test.ts` (22 tests de las 11 queries con db mockeado). Los 625+ tests existentes pasan sin cambios (camino `status=draft` byte-igual — verificado contra `pages-happy.spec.ts`).
- API (Playwright): `tests/api/admin/marketing/pages-draft-guard.spec.ts` (401 sin sesión, 403 USER, 404 IDOR publish/discard, 404 sección ajena + 400 reorder sobre draft) y `tests/api/admin/marketing/pages-draft-happy.spec.ts` (SQL real: editar→sections intacto+drafts llenos+draft_started_at→publish→live reflejado con uuids preservados+draft limpio→audits `draft_auto_created`/`draft_published` con userId correcto→publish idempotente sin audit nuevo→discard sin efecto público→despublicar limpia draft en la misma tx). Skips ambientales documentados (sin `DATABASE_URL` / migración 0008 sin apply).
- E2E (Playwright): `tests/e2e/cms-draft-publish.spec.ts` — editar→banner→preview borrador ≠ live→publicar→visible en el público; editar→descartar con AlertDialog→live intacto. Skips ambientales documentados.

### Iteración de fix (@qa-fix, 2026-10-31) — B1/B2 del release-report

- **B1 (test-only)**: slug único por test en `cms-draft-publish.spec.ts` (`${SUFFIX}-publish` / `${SUFFIX}-discard`) → tags de caché `pages:<slug>` herméticos por test; el `cleanupMarketing` por prefijo cubre ambos.
- **B2 (query + test)**: tiebreak determinista `sort_order, created_at, id` en las 5 queries de listado de secciones (patrón galleries + `id` para empates de `now()` en INSERT multi-fila): `listSectionsByPage`, `initDraftFromLive`, `listDraftSections` y drafts/live de `promoteDraft`; el SQL crudo de `pages-draft-happy.spec.ts` usa los mismos tiebreaks. Cierra el riesgo de orden de secciones empatadas.
- Suffix aleatorio en ambos specs de drafts (colisión `Date.now()` entre workers de `--repeat-each`). Detalle: `production_artifacts/2026-10-31-drafts-cms/repair-report.md`.

### Pendientes de DB

- Migración `drizzle/0008_fluffy_maddog.sql` **sin apply** (falta `DATABASE_URL`): ejecutar `DATABASE_URL="..." pnpm run db:migrate` y verificar `marketing_section_drafts` + `marketing_pages.draft_started_at` vía `information_schema.columns` (comandos exactos en `production_artifacts/2026-10-31-drafts-cms/migration-notes.md`). Hasta entonces, los specs API/E2E de borradores se saltan limpio (skip ambiental documentado).

## ✨ Fase I — Preview real del CMS admin con iframe — 2026-10-31

> status: released
> release: v0.2
> date: 2026-10-31
> change_id: 2026-10-31-preview-real
> module: marketing
> tags: [cms, preview, ui, security]

### Problema

El tab Preview del editor de páginas renderizaba los blocks con `BlockRenderer` inline (mock del sitio, sin header/footer ni layout real, sin estilos globales) → los editores no veían lo que vería el visitante y no podían revisar un borrador fuera del editor. Tampoco existía forma de abrir una página draft en una pestaña (el botón "Ver página" solo aplicaba a published y `/[slug]` filtra drafts).

### Solución Implementada

- **Ruta preview (C1)**: `app/preview/[id]/page.tsx` — page route RSC con **guard 404 sin redirect** (invariante `UUID_RE → getPageById → canAccessPreview(ACTIVE + admin.access) → validateAdmin()` como defensa en profundidad, duplicado en `generateMetadata` para preservar el hard 404 antes del boundary de streaming), `force-dynamic`, `robots noindex`, layout `(public)` real (header/footer) + `listSectionsByPage` → `<SectionBlock>` (mismo shape que `/{slug}`; drafts se renderizan para admins — ese es el valor). Nunca 401/403/3xx; fallback documentado: soft-404 (200 + noindex, sin contenido protegido).
- **Reserved slug (C2)**: `"preview"` en `RESERVED_SLUGS` — defensa doble con la ruta estática (schema → 400, sitemap excluido, `/[slug]` → notFound).
- **Editor (C3)**: tab Preview reescrito — chrome "Vista temporal" + badge **"Borrador"** iff `status==='draft'` (fuera del iframe: paridad total, D4) + link "Abrir en pestaña" + banner dirty honesto (`syncedSections` vs `sections`) + **`PreviewFrame`** (iframe same-origin a `/preview/{id}?v=`, viewports 1440/834/390 con `transform: scale` + `ResizeObserver`, gate `scale > 0`). `?v=` = cache-bust de navegador que se incrementa en cada persist (`handleSectionsChange`, `savePage`). Se eliminó el render inline `BlockRenderer` del tab (cambio intencional: los errores por bloque siguen visibles en el SectionEditorDialog).
- **Secciones (C4)**: `onSectionsChange(next, opts?)` con `persisted:false` solo en el reorder optimista (firma retrocompatible; éxito/rollback/create/update/delete usan default persistido → sin falsos dirty).
- **Helper + botones (C5)**: `lib/marketing/public-href.ts` (puro: draft → `/preview/{id}`, published → `/` si `home` else `/{slug}`) + botón "Ver página" en `page-list.tsx` (drafts **activos** a `/preview/{id}`, divergencia documentada con latampay) y en el header del editor (solo published).
- **Seguridad**: `X-Frame-Options: DENY → SAMEORIGIN` en `next.config.mjs` (aprobado; cross-origin sigue bloqueado; CSP sin `frame-ancestors`, `frame-src 'self'` ya presente; reversible en 1 línea).

### Archivos Modificados

- **Nuevos**: `app/preview/[id]/page.tsx`, `lib/marketing/public-href.ts`
- **Editados**: `lib/marketing/reserved-slugs.ts`, `components/admin/marketing/page-editor.tsx`, `components/admin/marketing/section-stack.tsx`, `components/admin/marketing/page-list.tsx`, `next.config.mjs` (XFO), `FEATURES.md`, `ARCHITECTURE.md`
- **Sin cambios explícitos**: `lib/api-docs/spec.ts` (0 endpoints nuevos — page route RSC, no endpoint), DB/schema/queries (0 migraciones), `auth.ts`/`lib/auth/*` (solo consumo), `lib/auth/protected-routes.ts`, CSP

### Tests

- Unit: `tests/unit/marketing/public-href.test.ts` (AC1: published/draft/`home`→`/`), `tests/unit/marketing/schemas.test.ts` (+`isReservedSlug("preview")` AC6), `tests/unit/marketing/page-editor-preview.test.tsx` (jsdom + RTL con mocks O1: `next/navigation`, SectionStack, `ResizeObserver` stub; dirty banner optimista≠persistido, badge draft/published, iframe `?v=`, link).
- API (Playwright): `tests/api/admin/preview-guard.spec.ts` — 200 admin con hero + `<title>Preview:` + noindex / 404 anónimo / 404 USER / 404 id malformado / 404 id inexistente; jamás 3xx (`maxRedirects: 0`) ni contenido draft sin sesión; skips ambientales documentados (sin servidor / `DATABASE_URL`).
- E2E (Playwright): `tests/e2e/admin-preview.spec.ts` — tab Preview con layout real dentro del frame (header + hero), badge "Borrador" → Publicar → ausente, toggle viewport 1440↔390, "Abrir en pestaña", refresh `?v=` tras reorder persist, público `/{slug}` intacto; skips ambientales documentados.

## ✨ Fase H — Sistema de galerías de CMS — 2026-10-30

> status: released
> release: v0.2
> date: 2026-10-30
> change_id: 2026-10-30-galerias-cms
> module: admin
> tags: [galleries, cms, media, ui, db, api]

### Problema

El CMS solo podía mostrar imágenes embebidas en blocks de config JSON o en la media library suelta: no existía una entidad "galería" reutilizable (colección de fotos con orden, alt y activación por imagen) que un editor pudiera mantener una vez y referenciar desde cualquier página vía una key. Tampoco había endpoint público cacheado ni block de carrusel para renderizarlas en el sitio.

### Solución Implementada

- **DB (C1)**: tablas `galleries` (key unique ≤100, name ≤200, description) y `gallery_images` (FK cascade, url ≤500, alt ≤300, sortOrder, isActive, índice único galleryId+url) + relations/types; valor `'gallery'` al final de `marketingBlockTypeEnum` (11 values); migración offline `drizzle/0007_tiny_mercury.sql` (generada con `db:generate`, **sin apply** por falta de `DATABASE_URL`); queries puras en `lib/db/queries/galleries.ts` (12 funciones con conteos).
- **Auth (C2)**: capability `galleries.manage` (SUPER_ADMIN/ADMIN) en `lib/auth/role-utils.ts` + bloque `ADMIN GALLERIES` en `lib/auth/protected-routes.ts`.
- **API admin (C3)**: `lib/validations/galleries.ts` (key slug, create/update con ≥1 campo, XOR file/url, host `*.vercel-storage.com`, tope 20 imágenes, reusa allowlist de media); 4 rutas: `GET/POST /api/admin/galleries`, `GET/PATCH/DELETE /api/admin/galleries/[id]` (DELETE con blob cleanup best-effort solo para URLs con `/galleries/` — D10), `POST .../images` (multipart file XOR url; 409 unique, 413 >4 MB, 502 blob, 503 sin token, rollback blob↔DB), `PATCH/DELETE .../images/[imageId]`; guard `galleries.manage` + audit + `revalidateMarketing(invalidateForEntity("gallery", key))` en cada mutación; cache `galleryTag`/`galleriesAll`/`getCachedGallery`/entidad `"gallery"` en `lib/marketing/cache.ts`.
- **API pública (C4)**: `GET /api/public/galleries/[key]` cacheado con `PUBLIC_CACHE_HEADERS` (sin auth ni rate limit — D6); 200 con solo imágenes activas, `images: []` si no hay activas, 404 key desconocida.
- **UI admin (C5)**: `/admin/galleries` (server: `validateAdmin('galleries.manage')` + `listGalleries` + `isBlobConfigured`); `gallery-list.tsx` (tabla + search + paginación + create dialog Zod + delete confirm Sonner), `gallery-panel.tsx` (rename, grid de imágenes con alt/toggle/reorder ↑↓ en 2 PATCH de swap/delete, banner degradado sin token), `gallery-upload-dialog.tsx` (file XOR url); nav "Galerías" en `app/admin/layout.tsx`.
- **Block público (C6)**: `gallerySchema` en registry (11 keys), re-export, block server `components/marketing/blocks/gallery.tsx` (`getCachedGallery` → null si vacío) + `gallery-carousel.tsx` (crossfade, dots `aria-current`, keyboard ←/→, a11y, aspect 16/9), `gallery-preview.tsx` en `BLOCKS`, dispatcher server `components/marketing/section-block.tsx` (`DOMAIN_BLOCKS`) parcheando las 2 páginas públicas, `gallery-form.tsx` + label/form/default en `section-type-forms`.
- **Blueprint (C7)**: `anchors.json` re-baseado (13 replace ops + 1 append, 8 copies) y drift guard con baseline 11/11.
- **api-docs (C8)**: `lib/api-docs/schemas/galleries.ts` + `lib/api-docs/paths/admin-galleries.ts` (8 ops) + `lib/api-docs/paths/public-galleries.ts` + composición en `lib/api-docs/spec.ts` (paths, tags, schemas) + enum `blockType` ×3 += `'gallery'`.
- **Docs (C9)**: entrada en FEATURES.md, sección "Galerías (Fase H)" + estructura de carpetas en ARCHITECTURE.md.

### Archivos Modificados

- **Nuevos**: `lib/db/queries/galleries.ts`, `lib/validations/galleries.ts`, `app/api/admin/galleries/route.ts`, `app/api/admin/galleries/[id]/route.ts`, `app/api/admin/galleries/[id]/images/route.ts`, `app/api/admin/galleries/[id]/images/[imageId]/route.ts`, `app/api/public/galleries/[key]/route.ts`, `app/admin/galleries/page.tsx`, `components/admin/galleries/gallery-list.tsx`, `components/admin/galleries/gallery-panel.tsx`, `components/admin/galleries/gallery-upload-dialog.tsx`, `components/marketing/blocks/gallery.tsx`, `components/marketing/blocks/gallery-carousel.tsx`, `components/marketing/blocks/gallery-preview.tsx`, `components/marketing/section-block.tsx`, `components/admin/marketing/section-type-forms/gallery-form.tsx`, `lib/api-docs/schemas/galleries.ts`, `lib/api-docs/paths/admin-galleries.ts`, `lib/api-docs/paths/public-galleries.ts`, `drizzle/0007_tiny_mercury.sql`
- **Editados**: `lib/db/schema.ts`, `lib/db/queries/index.ts`, `lib/auth/role-utils.ts`, `lib/auth/protected-routes.ts`, `lib/marketing/cache.ts`, `lib/marketing/schemas/blocks.ts`, `lib/marketing/schemas/index.ts`, `lib/api-docs/spec.ts`, `lib/api-docs/schemas/marketing.ts`, `app/admin/layout.tsx`, `app/(public)/page.tsx`, `app/(public)/[slug]/page.tsx`, `components/marketing/block-renderer.tsx`, `components/admin/marketing/section-type-forms/index.tsx`, `blueprint/templates/domain-blocks/profiles/anchors.json`, `blueprint/templates/domain-blocks/profiles/section-block.tsx`, `blueprint/templates/domain-blocks/profiles/README.md`, `tests/unit/blueprint-domain-blocks.test.ts`, `tests/unit/marketing/schema.test.ts`, `tests/unit/marketing/schemas.test.ts`, `tests/unit/auth/role-utils.test.ts`, `ARCHITECTURE.md`, `FEATURES.md`

### Tests

- Unit: `tests/unit/galleries/validations.test.ts` + `tests/unit/galleries/gallery-carousel.test.tsx` (carousel con docblock jsdom), `tests/unit/db/galleries-queries.test.ts` (12 queries con db mockeado), `tests/unit/auth/role-utils.test.ts` (matriz `galleries.manage`), `tests/unit/marketing/schema.test.ts` + `tests/unit/marketing/schemas.test.ts` (11 values + casos gallerySchema), drift guard `tests/unit/blueprint-domain-blocks.test.ts` (11/11).
- API (Playwright): `tests/api/admin/galleries/guard.spec.ts` (401/403 ×8 rutas; diferencial EDITOR), `tests/api/admin/galleries/galleries-happy.spec.ts` (SQL real: CRUD + upload + 409/400 + tope 20 + cascade), `tests/api/public/galleries-happy.spec.ts` (200 cacheado + solo activas + `images: []` + 404).
- E2E (Playwright): `tests/e2e/admin-galleries.spec.ts` — flujo navegable `/admin/galleries`: crear → agregar imagen por URL → verla en el listado (1/1) → eliminar; skips ambientales documentados (sin servidor / `DATABASE_URL` / migración 0007). `tests/e2e/public-gallery-block.spec.ts` — block `gallery` en página pública creada por SQL directo: carrusel visible (`role="region"` + `aria-roledescription="carrusel"` + dots con `aria-current` + primera imagen) y tolerancia de galería sin imágenes activas (200 sin carrusel); skips ambientales documentados (sin servidor / `DATABASE_URL` / migración 0007).

### Pendientes de DB

- Migración `drizzle/0007_tiny_mercury.sql` **sin apply** (falta `DATABASE_URL`): ejecutar `DATABASE_URL="..." pnpm run db:migrate` y verificar `SELECT column_name FROM information_schema.columns WHERE table_name = 'galleries' AND column_name = 'key'` (comandos exactos en `production_artifacts/2026-10-30-galerias-cms/migration-notes.md`). Hasta entonces, los specs API/E2E de galería se saltan limpio (skip ambiental documentado).

## ✨ Fase G — CI completo + health sha (identidad de deploy) — 2026-10-29

> status: released
> release: v0.2
> date: 2026-10-29
> change_id: 2026-10-29-ci-health-sha
> module: infra
> tags: [ci, health, deploy, workflows]

### Problema

El skeleton solo tenía `ci.yml` (gates estáticos en `push`): **no corría API tests ni E2E**, y `/api/health` no exponía identidad de deploy → era imposible verificar en CI que el deploy en producción sirve el commit recién mergeado (incidente 2026-10-26: el alias aceptaba el deploy anterior con solo-200). Sin `post-deploy.yml` ni `e2e-preview.yml`, no había poll por SHA ni smoke de previews.

### Solución Implementada

- **`lib/health/deploy-sha.ts`**: helper puro `resolveDeploySha(env = process.env)` = `VERCEL_GIT_COMMIT_SHA || VERCEL_GIT_COMMIT_ID || null` (`||` trata `""` como ausente; sin literal `"dev"` — rompería el poll estricto). Env inyectable → unit test sin tocar `process.env`.
- **`/api/health`**: campo aditivo `sha` en **ambos** payloads (200 healthy + 500 unhealthy) — retrocompatible (0 consumidores existentes). `HealthResponse` en `lib/api-docs/spec.ts` actualizado (`sha` string nullable).
- **`ci.yml`**: trigger `push + pull_request`; paso **API tests** post-Build solo en PRs internos (`head.repo.full_name == repository`, sin `pull_request_target`), `DATABASE_URL`/`NEXTAUTH_SECRET` solo a nivel de paso, readiness `/api/health` ≤120s y **`npx playwright test tests/api/` directo** (O2: el gate `--api` es warning + sin pipefail + timeout 120s → no bloquearía). **O1**: fallback dummy `NEXTAUTH_SECRET` a nivel job (Build de fork PRs no falla). **O4**: guard de ambos secrets → skip con `::warning::` + exit 0. **O7**: `cancel-in-progress` condicional a PR.
- **`post-deploy.yml`** (nuevo): poll **estricto** por `sha == github.sha` portado literal de latampay (backoff 5s→60s, 600s, `jq -r '.sha // empty'`, sin fallback solo-200). **O3**: var `NEXT_PUBLIC_BASE_URL` ausente → skip con warning (run verde) en vez de `exit 1`; smoke condicional a `hashFiles('scripts/smoke.mjs')` (script no portado — YAGNI); sin paso check-runs (D4).
- **`e2e-preview.yml`** (nuevo): dispatch-only (input `preview-url` o var `PREVIEW_URL`), `continue-on-error: true`, suites públicas reales (`marketing-public`, `public-sitemap` — **16 specs de tests/api/** en CI, no 22: O5), bug de `echo` doble del port corregido (`$GITHUB_OUTPUT`).
- **Docs**: sección `CI/CD y Deploy` en ARCHITECTURE.md, sección CI comentada en `.env.example`, artefactos corregidos (O5 cifra de specs, O6 `--api-docs` inexistente → typecheck).

### Archivos Modificados

- `lib/health/deploy-sha.ts` (nuevo), `app/api/health/route.ts`, `lib/api-docs/spec.ts`
- `.github/workflows/ci.yml` (edit), `.github/workflows/post-deploy.yml` (nuevo), `.github/workflows/e2e-preview.yml` (nuevo)
- `tests/unit/deploy-sha.test.ts` (nuevo)
- `.env.example`, `ARCHITECTURE.md`, `FEATURES.md`, `production_artifacts/2026-10-29-ci-health-sha/`

### Tests

- `tests/unit/deploy-sha.test.ts` — 4 casos: prefiere `VERCEL_GIT_COMMIT_SHA`, cae a `VERCEL_GIT_COMMIT_ID`, `null` sin env, `""` tratado como ausente (`||`).
- API/E2E: sin specs nuevos (endpoint preexistente, 0 tests/UI leen el payload); el paso CI reutiliza los 16 specs de `tests/api/` y `e2e-preview.yml` los 2 specs públicos de `tests/e2e/`.

### Variables de Entorno

Ninguna nueva en runtime. Documentadas (comentadas) en `.env.example` para GitHub: `DATABASE_URL_PREVIEW`, `NEXTAUTH_SECRET_PREVIEW` (secrets, environment preview), `NEXT_PUBLIC_BASE_URL` (var, environment production), `PREVIEW_URL` (var, environment preview). El gate `--env-vars` no las exige (no aparecen como `process.env.*` en código TS).

## ✨ Domain blocks inyectables por el blueprint (Fase F) — 2026-10-29

> status: released
> release: v0.2
> date: 2026-10-29
> change_id: 2026-10-29-domain-blocks-blueprint
> module: marketing
> tags: [blueprint, cms, domain, scaffold]

### Problema

El CMS renderiza 10 config blocks cuyo contenido vive en la config JSON de la sección. Proyectos reales necesitan **domain blocks** (server components que leen tablas de dominio propias con caché tags, patrón latampay: `team`, `services`…), pero no existía mecanismo para agregarlos sin hardcodearlos en el skeleton ni contaminar el enum compartido `marketing_block_type` y `drizzle/` de todos los consumidores.

### Solución Implementada

- **Opción A (inyección)**: módulo opcional versionado en `blueprint/templates/domain-blocks/profiles/` (13 artefactos: schema/registry snippets, preview client, block server, dispatcher `SectionBlock`, query con cache tag `domain:profiles` + `safe()` → `[]`, form, seed idempotente, README de rename y 3 tests) que `scripts/init-project.mjs` inyecta en el clon con `--domain-block profiles` (flag nuevo + `VALID_DOMAIN_BLOCKS` + mapeo `pick('domainBlock', blueprint.Q16)`). El skeleton queda intacto: **cero diff en `drizzle/` y `lib/db/schema.ts`**.
- **Doble registro** (H1: `block-renderer.tsx` es `"use client"`): `ProfileGridBlock` (server, DB) se inyecta como `DOMAIN_BLOCKS` de components/marketing/section-block.tsx (dispatcher server — snippet en `blueprint/templates/domain-blocks/profiles/section-block.tsx` — que parchea solo las 2 páginas públicas con fallback a `BlockRenderer`); `ProfileGridPreview` (client, sin DB) se registra en `BLOCKS` + el form del selector de bloques (snippet en `blueprint/templates/domain-blocks/profiles/form.tsx`). Selector admin y API quedan cubiertos vía `BLOCK_TYPE_REGISTRY` (H3); sin endpoints nuevos (D4).
- **`anchors.json` fuente única** (D5): 16 ops replace/replaceAll + 1 append + 9 copies, ejecutadas por el script y **validadas contra el baseline** por el drift guard `tests/unit/blueprint-domain-blocks.test.ts` (gate `unit`; `find` ×`expectCount` + replace no pre-aplicado + snippets transpilan + registry-snippet `safeParse` + baseline 10/10 + `tsconfig.exclude`). Ajuste O1 del design-review: el guard usa el marker `.validation/injected` (que escribe el script tras inyectar) para saltarse en clon las aserciones de "baseline limpio" (ahí son 11).
- **init-project**: modo inyección-only sobre clon existente (H8: target poblado + `--domain-block` explícito + parece clon → solo inyecta), `--dry-run` listando el plan completo, idempotencia total (registry con el block → skip; op aplicada → skip; ancla ausente → error fatal accionable), flujo fresh-clone `copies+ops → pnpm install → db:generate offline (graceful + verificación warn de _journal.json y SQL) → db:migrate (graceful) → seed (graceful, count-guard, exit 0)`.
- **Blueprint**: Q16 (`null | "profiles"`) en `questionnaire.md` + `config-mapping.md` (tabla + mapping JSON) + `answers-example.json` + FAQ y fila Q16 en `blueprint/README.md` + ejemplo `--domain-block profiles` en `QUICKSTART.md`.
- **Docs**: `ARCHITECTURE.md` §Domain blocks inyectables (patrón de 3 registros, anclas, flujo en clon, marker); feature-spec §Alcance reconciliado con D1 (preview client en `BLOCKS` + registro server en `DOMAIN_BLOCKS`), D3 (tabla `domain_profiles`) y AC1 (seed ejecutado **o degradado con warning**).

### Archivos Modificados

- `blueprint/templates/domain-blocks/profiles/**` (13 archivos nuevos, inertes en el skeleton)
- `scripts/init-project.mjs` (flag `--domain-block`, `injectDomainBlock`, modo inyección-only, db:generate/seed graceful, marker)
- `tsconfig.json` (`exclude: blueprint/templates`)
- `tests/unit/blueprint-domain-blocks.test.ts` (nuevo, drift guard), `tests/unit/blueprint/init-project.test.ts` (+1 smoke `--domain-block invalido`)
- `blueprint/questionnaire.md`, `blueprint/config-mapping.md`, `blueprint/answers-example.json`, `blueprint/README.md`, `QUICKSTART.md`
- `ARCHITECTURE.md`, `FEATURES.md`, `production_artifacts/2026-10-29-domain-blocks-blueprint/` (feature-spec reconciliado + app-notes)

### Tests

- `tests/unit/blueprint-domain-blocks.test.ts` — drift guard: 13 artefactos + 16 anclas ×expectCount contra el baseline + replace no pre-aplicado + 8 snippets TS transpilan sin errores de sintaxis + `profileGridSchema.safeParse` (defaults ok, 0/99 fallan) + tolerancia `parseBlockConfig('block_inexistente')` + `tsconfig.exclude`; con `.validation/injected` (clon) salta solo lo baseline-dependent (20 skipped verificados en clon inyectado).
- `tests/unit/blueprint/init-project.test.ts` (+1) — `--domain-block invalido` sale con error listando `profiles`.
- En el clon (viajan por `copies`; en el skeleton viven en el template): `blueprint/templates/domain-blocks/profiles/tests/unit/domain-blocks-profiles.test.ts` (defaults/rechazo del schema + `safeProfiles` → `[]` con DB caída), `blueprint/templates/domain-blocks/profiles/tests/api/profile-grid-happy.spec.ts` (POST secciones `profile_grid` con SQL real: 201 + config persistida + defaults + 400 limit 99; guards ya cubiertos por `guard.spec.ts`), `blueprint/templates/domain-blocks/profiles/tests/e2e/profile-grid-block.spec.ts` (página publicada + seed 2 perfiles → nombres visibles en `/{slug}` + sección con config inválida no rompe la página).
- Verificación E2E de inyección (clon real temporal): schema/enum/registry (11 keys) parcheados, migración `0007` generada por `db:generate` offline con `ADD VALUE 'profile_grid'` + `CREATE TABLE "domain_profiles"`, `tsc --noEmit` en verde en el clon (red H4), drift guard skipea con el marker, re-ejecución → "ya inyectado, omitiendo", dir temporal limpiado.

### Variables de Entorno

Ninguna.

## ✨ SEO técnico (sitemap/robots) + domain settings (Fase E) — 2026-10-29

> status: released
> release: v0.2
> date: 2026-10-29
> change_id: 2026-10-29-seo-domain-settings
> module: marketing
> tags: [seo, settings, ui, api]

### Problema

El skeleton no expone `/sitemap.xml` ni `/robots.txt` (buscadores no reciben mapa del sitio ni directivas de rastreo: el CMS queda huérfano de indexación) y no existe capa de domain settings: `NEXT_PUBLIC_GTM_ID` estaba declarada en `.env.example` pero con 0 usos — no se inyectaba ningún tag de analítica, y no había dónde persistir `contact_email` ni `maintenance_mode`.

### Solución Implementada

- **Sitemap híbrido (AC1)**: `app/sitemap.ts` con builder puro exportado en `lib/marketing/sitemap-builder.ts` (`buildSitemap(baseUrl, {pages, posts, products})`) — estáticas (`/`, `/blog`, `/shop`, `/login`, `/register`) + `/${slug}` de páginas publicadas + `/blog/${slug}` + `/shop/${slug}`; excluye drafts (query solo `published`) y slugs reservados (filtro defensivo `isReservedSlug`); URLs absolutas vía `NEXT_PUBLIC_BASE_URL` (fallback `http://localhost:3000`). **Nunca lanza**: try/catch → degrada a solo estáticas sin DB (R1, verificado en dev sin `DATABASE_URL`).
- **Fuentes (O2)**: `listPublishedPages()` nueva en `lib/db/queries/marketing/pages.ts` + `getCachedPublishedPages()` (tag nuevo `pages:all`, revalidada por `invalidateForEntity("page")`); posts vía `getCachedPosts(500)` (**límite explícito** — el default es 20) y products vía `getCachedProducts()` existentes. **Sin migración**.
- **Robots (AC2)**: `app/robots.ts` → `buildRobots()` con `rules: { userAgent: "*", allow: "/", disallow: ["/admin","/api","/dashboard","/settings"] }` + `sitemap: {BASE_URL}/sitemap.xml` (shape Next 16 `MetadataRoute.Robots`).
- **Domain settings (AC3)**: `lib/marketing/domain-settings.ts` — resolvers puros `setting (DB) → env → literal` que **nunca lanzan**: `resolveContactEmail` (fallback `DEFAULT_CONTACT_EMAIL`), `resolveGtmId` (env `NEXT_PUBLIC_GTM_ID` → `null`), `resolveMaintenanceMode` (`=== true`), y `getPublicDomainSettings()` con try/catch → DB caída = defaults. **`""`/whitespace = unset** (O1: el form admin envía strings vacíos).
- **Schema (O1)**: `settingsSchema` + `contact_email` (`z.union([z.literal(""), email max 200])`), `gtm_id` (trim ≤100), `maintenance_mode` (boolean) → el PATCH existente de `/api/admin/marketing/settings` los persiste/audita/revalida **sin tocar el route** (el filtro sigue siendo `settingsSchema.partial()`); `GET /api/public/settings/navigation` intacto.
- **UI pública**: `components/analytics/google-tag-manager.tsx` (server component, snippet estándar async + `<noscript>` iframe; `gtmId == null` → `return null` = **0 tags**, AC4) renderizado en `app/(public)/layout.tsx`; `contact_email` como `mailto:` aditivo en `components/layout/footer.tsx` (prop opcional).
- **UI admin**: sección "Dominio y analítica" en `components/admin/marketing/settings-form.tsx` (inputs `contact_email`/`gtm_id` + `Switch` `maintenance_mode` con helper text *"se activará en una versión posterior (v0.3)"* — D1). Estado del form en snake_case = keys de DB → `save()` sin cambios.
- **API docs**: `SettingsInput` en `lib/api-docs/schemas/marketing.ts` +3 propiedades; `spec.ts` y paths intactos (sin endpoints nuevos).
- **Env**: sin cambios — `NEXT_PUBLIC_GTM_ID` y `NEXT_PUBLIC_BASE_URL` ya estaban en `.env.example`.

### Archivos Modificados

- `lib/marketing/sitemap-builder.ts`, `app/sitemap.ts`, `app/robots.ts`, `lib/marketing/domain-settings.ts`, `components/analytics/google-tag-manager.tsx` (nuevos)
- `lib/db/queries/marketing/pages.ts`, `lib/marketing/cache.ts`, `lib/marketing/schemas/entities.ts` (editados)
- `app/(public)/layout.tsx`, `components/layout/footer.tsx`, `components/admin/marketing/settings-form.tsx` (editados)
- `lib/api-docs/schemas/marketing.ts`, `FEATURES.md`, `ARCHITECTURE.md` (docs)

### Tests

- `tests/unit/marketing/domain-settings.test.ts` — resolvers (setting gana sobre env, `""` → fallback/unset, env vacía → null) + `getPublicDomainSettings` con `getCachedSettings` rechazando → defaults sin throw (AC3).
- `tests/unit/marketing/sitemap.test.ts` — builder puro (estáticas + dinámicas, slugs reservados excluidos, URLs absolutas con base custom, 0 DB → estáticas) + wrapper `app/sitemap.ts` mockeando caché (**`getCachedPosts(500)`** O2, degradación R1) + `buildRobots` (AC1/AC2).
- `tests/unit/marketing/google-tag-manager.test.tsx` — `gtmId=null` → markup vacío (0 tags); con ID → script + iframe (AC4).
- `tests/unit/marketing/schemas.test.ts` (+1 caso) — `settingsSchema` acepta `contact_email: ""` (regresión O1), rechaza email malformado/gtm_id >100/tipo incorrecto y `.partial()` filtra keys desconocidas (R3).
- `tests/unit/marketing/cache.test.ts` (+2 casos) — `getCachedPublishedPages` key/tag `pages:all`; `invalidateForEntity("page")` incluye `pages:all`.
- `tests/api/marketing/domain-settings.spec.ts` — 401 sin sesión, 400 email inválido, 200 con `contact_email: ""` (O1) y happy-path SQL real: PATCH 3 keys → 200 + filas en `marketing_settings` + `audit_logs` UPDATE por key; skips ambientales documentados (`DATABASE_URL`, servidor).
- `tests/e2e/public-sitemap.spec.ts` — `/sitemap.xml` 200 + `<urlset>` + URLs absolutas, `/robots.txt` 200 + `Disallow: /admin` + `Sitemap:`, Home sin `googletagmanager.com` (AC4); probe `/robots.txt` (ejecutable **sin DB** por degradación estática) + skips documentados (servidor caído, home sin DB, gtm_id configurado en el entorno).

## ✨ Contactos persistidos + bandeja admin (Fase D) — 2026-10-29

> status: released
> release: v0.2
> date: 2026-10-29
> change_id: 2026-10-29-contactos-persistidos
> module: admin
> tags: [contacts, db, ui, api, audit]

### Problema

El formulario público de contacto validaba y respondía `{ok:true}` pero no guardaba nada: los mensajes se perdían, sin historial, sin triage ni visibilidad en el back-office. No había forma de saber quién contactó ni qué se respondió.

### Solución Implementada

- **DB**: tabla `contact_messages` (8 columnas, enum `contact_status` new/contacted/closed, índice `status+createdAt`, sin FK a users — visitantes anónimos) + queries puras en `lib/db/queries/contacts.ts` (Commit 1 @db-engineer). Migración `drizzle/0006_*.sql` generada con `db:generate` — **pendiente de apply** (sin DATABASE_URL, convención Fase B/C).
- **Persistencia pública (C2)**: `POST /api/public/contact` INSERTa tras validar Zod + audit CREATE con **actor nulo** (entity `contact_message`, sin auditar `message` por PII). Rate limit, headers `no-store` y respuesta `{ok:true}` 200 **sin cambios** (retrocompat D2). INSERT falla → 500 genérico documentado; audit falla → log + 200 igual (best-effort).
- **Validations (C2)**: `lib/validations/contacts.ts` — `contactTriageSchema` (≥1 campo vía superRefine D5, status enum, notes ≤2000 nullable) + `contactListQuerySchema` (limit 1..100 def 50, offset, status).
- **Endpoints admin (C3)**: `GET /api/admin/contacts` (200 `{contacts,total}` / 400 Zod) y `PATCH /api/admin/contacts/[id]` (200 / 400 ≥1 campo / 404) — guard `guardAdmin(session, 'contacts.view')` (401 sin sesión, 403 USER y 403 EDITOR) + audit UPDATE (entity `contact_message`, `contact_status_changed`, valores viejos/nuevos). **Sin DELETE** (historial por diseño D8).
- **UI (C4)**: `app/admin/contacts/page.tsx` (`validateAdmin('contacts.view')`, fetch inicial con try/catch → **banner degradado "Migración pendiente" si la tabla no existe** — patrón nuevo aceptado en O4) + `components/admin/contacts/` (`contacts-table.tsx` con filtro por status vía query param, paginación offset y estados loading/empty/error; `contact-detail-dialog.tsx` mensaje completo + select status + textarea notes → PATCH con toast Sonner; `contact-status-badge.tsx` con CSS variables). Texto plano React, sin `dangerouslySetInnerHTML` (D6).
- **Nav**: link "Contacts" (icono Mail) en `app/admin/layout.tsx` junto a Marketing/Media (sin lógica de roles en el layout; la capability la enforcea la página).
- **API docs (C2/C5)**: `lib/api-docs/paths/admin-contacts.ts` + `lib/api-docs/schemas/contacts.ts` (compose en `spec.ts`) y actualización del POST público en `lib/api-docs/paths/public-marketing.ts` (persistencia + respuesta 500, O2).

### Archivos Modificados

- `lib/db/schema.ts`, `drizzle/0006_*.sql`, `drizzle/meta/_journal.json` (Commit 1 @db-engineer)
- `lib/db/queries/contacts.ts` (nuevo, Commit 1)
- `lib/validations/contacts.ts`, `app/api/public/contact/route.ts`, `lib/api-docs/paths/public-marketing.ts` (C2)
- `app/api/admin/contacts/route.ts`, `app/api/admin/contacts/[id]/route.ts` (nuevos, C3)
- `lib/api-docs/paths/admin-contacts.ts`, `lib/api-docs/schemas/contacts.ts` (nuevos), `lib/api-docs/spec.ts` (C3/C5)
- `app/admin/contacts/page.tsx`, `components/admin/contacts/contacts-table.tsx`, `components/admin/contacts/contact-detail-dialog.tsx`, `components/admin/contacts/contact-status-badge.tsx` (nuevos, C4)
- `app/admin/layout.tsx`, `FEATURES.md`, `ARCHITECTURE.md` (C4/C5)

### Tests

- `tests/unit/contacts-validations.test.ts` — triage (≥1 campo, enum, notes max/null) + listQuery (defaults, clamp).
- `tests/unit/db/contacts-queries.test.ts` — queries (Commit 1).
- `tests/api/admin/contacts/guard.spec.ts` — 401 sin sesión + 403 USER y 403 EDITOR (diferencial `contacts.view` vs `admin.access`).
- `tests/api/admin/contacts/contacts-happy.spec.ts` — POST público → fila SQL real → GET admin → PATCH → audit_logs UPDATE con actor → 400 body vacío → 404; skips ambientales documentados (`DATABASE_URL`, servidor, migración 0006).
- `tests/api/public/marketing-happy.spec.ts` — probe-skip O1: si el POST responde 500 se verifica `contact_messages` en `information_schema` y se skipea con razón explícita (sin fallar en rojo pre-migración).
- `tests/e2e/admin-contacts.spec.ts` — redirect sin sesión, happy-path ADMIN (heading, fila, detalle, triage a "Cerrado" con toast + badge) y redirect USER; skips ambientales documentados.

### Pendientes de DB

- `pnpm run db:migrate` para aplicar `drizzle/0006_*.sql` + verificar columnas de `contact_messages` en `information_schema.columns` (regla AGENTS.md); recién entonces el POST público persiste de verdad y los happy-path/E2E corren sin skip.

## ✨ Media Library (Fase C) — 2026-10-29

> status: released
> release: v0.2
> date: 2026-10-29
> change_id: 2026-10-29-media-library
> module: admin
> tags: [media, blob, ui, db, api]

### Problema

El back-office no tiene forma de gestionar imágenes: no existe biblioteca de media para subir, listar, buscar y borrar assets usados por el CMS y el equipo. Cada feature que necesite imágenes dependería de URLs externas sin control, sin auditoría ni guards.

### Solución Implementada

- **DB**: tabla `uploaded_files` (10 columnas, FK `uploaded_by` → users `set null`, índices `uploaded_by_idx` + `created_at_idx`) + queries puras en `lib/db/queries/files.ts`. Migración `drizzle/0005_regular_betty_ross.sql` generada con `db:generate` — **pendiente de apply** (sin DATABASE_URL, convención Fase B).
- **Storage**: `lib/blob/client.ts` — cliente Vercel Blob REST v12 sin SDK: `blobPut` (pathname 100% server-side `media/{YYYY}/{MM}/{uuid}-{slug}`, `x-add-random-suffix`, retry 2 intentos solo en errores retryables), `blobDelete` (idempotente por URL), `isBlobConfigured()`, override dev `BLOB_API_URL`.
- **Validación**: `lib/validations/media.ts` — `mediaUploadSchema` (filename ≤255, `sizeBytes` ≤ `MAX_MEDIA_BYTES=4_194_304`, allowlist jpeg/png/webp/avif/gif **sin SVG** por XSS), `mediaListQuerySchema` (limit 1..100 default 50, offset ≥0, search ≤100).
- **Endpoints**: `app/api/admin/media/route.ts` (GET 200 `{files,total}` / 400 Zod; POST 201 con validación **antes** del blob, 400 MIME, 413 >4 MB, 502 si blob falla sin INSERT, 503 sin token, 500 con rollback blob↔DB) y `app/api/admin/media/[id]/route.ts` (DELETE 200 blob→fila, 404, 502 con fila intacta) — guard `guardAdmin(session, "media.manage")` + auditoría con los helpers genéricos `auditCreate`/`auditDelete` (entity `uploaded_file`, O5).
- **UI**: `app/admin/media/page.tsx` (`validateAdmin("media.manage")` → EDITOR redirige `/dashboard`, fetch inicial SQL real) + `components/admin/media/media-grid.tsx` (grid, búsqueda con debounce, paginación offset, delete con AlertDialog, copy-URL, estados loading/empty/error) + `components/admin/media/upload-dialog.tsx` (validación client + server, feedback Sonner). Estado degradado: sin `BLOB_READ_WRITE_TOKEN` → banner "Storage no configurado" + upload deshabilitado, GET sigue operativo (§7).
- **Nav**: `app/admin/layout.tsx` con links Marketing + Media en el header back-office (O3; la capability la enforcea cada página server-side, sin auth duplicada en visual).
- **API docs**: `lib/api-docs/paths/admin-media.ts` + `lib/api-docs/schemas/media.ts` + compose aditivo en `lib/api-docs/spec.ts`.

### Archivos Modificados

- `lib/db/schema.ts`, `drizzle/0005_regular_betty_ross.sql`, `drizzle/meta/_journal.json` (Commit 1 @db-engineer)
- `lib/db/queries/files.ts`, `lib/blob/client.ts`, `lib/validations/media.ts` (nuevos)
- `app/api/admin/media/route.ts`, `app/api/admin/media/[id]/route.ts` (nuevos)
- `lib/api-docs/paths/admin-media.ts`, `lib/api-docs/schemas/media.ts` (nuevos), `lib/api-docs/spec.ts`
- `app/admin/media/page.tsx`, `components/admin/media/media-grid.tsx`, `components/admin/media/upload-dialog.tsx` (nuevos)
- `app/admin/layout.tsx`, `.env.example`, `FEATURES.md`, `ARCHITECTURE.md`

### Tests

- `tests/unit/media-validations.test.ts` — allowlist (SVG rechazado), boundary 4 MB, filename, search ≤100.
- `tests/unit/blob-client.test.ts` — `isBlobConfigured`, `blobPut` (URL + headers v12 + suffix), retry 5xx/no-retry 4xx, `BLOB_API_URL` override, `blobDelete`.
- `tests/unit/media-endpoints.test.ts` — códigos exactos (201/200/400/413/502/503/401/404) y rollback blob↔DB con mocks.
- `tests/unit/db/files-queries.test.ts` — queries (Commit 1).
- `tests/api/admin/media/guard.spec.ts` — 401 sin sesión + 403 USER y EDITOR (diferencial `media.manage`).
- `tests/api/admin/media/media-happy.spec.ts` — GET 200 + paginación, POST 201 + SELECT fila SQL real, DELETE 200 + fila borrada; skips ambientales documentados (`DATABASE_URL`, servidor, migración 0005, `BLOB_READ_WRITE_TOKEN`).
- `tests/e2e/admin-media.spec.ts` — redirect sin sesión + happy-path ADMIN (heading/grid/upload dialog) con skips ambientales documentados.

### Variables de Entorno

- `BLOB_READ_WRITE_TOKEN` — token Vercel Blob (vacío → estado degradado: POST 503, UI con aviso).
- `BLOB_API_URL` — override dev del endpoint Blob REST (opcional).

### Pendientes de DB

- `pnpm run db:migrate` para aplicar `drizzle/0005_regular_betty_ross.sql` + verificar columnas de `uploaded_files` en `information_schema.columns` (regla AGENTS.md); recién entonces habilitar el happy-path completo y el E2E con sesión ADMIN.

## ✨ Project Blueprint: questionnaire + scaffolding para nuevos proyectos (2026-09-16)

> status: proposed
> release: v0.3
> date: 2026-09-16
> change_id: project-blueprint
> module: infra
> tags: [blueprint, scaffolding, templates, init]

### Problema

Cada proyecto nuevo requiere ~2 horas de setup manual (copiar, renombrar, configurar, migrar). No hay questionnaire que guíe las decisiones, ni templates por tipo de proyecto, ni script de scaffolding.

### Solución Implementada

- **`blueprint/questionnaire.md`** — 15 preguntas agrupadas en 3 bloques (Identidad, Features, Dominio) con tipos de respuesta definidos.
- **`blueprint/config-mapping.md`** — mapeo respuestas → acciones concretas (archivo a tocar + valor a escribir).
- **`blueprint/patterns/*.md`** — 5 templates de proyecto (saas, ecommerce, blog, services, education) con schema base, endpoints y UI pages.
- **`blueprint/templates/*.ts`** — snippets de schema, queries, API y tests.
- **`scripts/init-project.mjs`** — scaffolding automatizado: copia + renombrado + env + migrate + validate; acepta `--from-blueprint answers.json`.
- **`blueprint/README.md`** — documentación del flujo completo.

### Archivos Modificados

- `blueprint/questionnaire.md`, `blueprint/config-mapping.md`, `blueprint/patterns/*.md`, `blueprint/templates/*.ts`, `scripts/init-project.mjs`, `blueprint/README.md` (nuevos)

### Tests

- `tests/unit/blueprint/init-project.test.ts` — smoke test del script (dry-run con answers.json mínimo).

### Variables de Entorno

Ninguna nueva.

## ✨ Harness refactor: módulos + risk-rules (2026-09-16)

> status: released
> release: v0.3
> date: 2026-09-16
> change_id: harness-refactor
> module: infra
> tags: [harness, modules, refactor, risk-policy]

### Problema

`scripts/validate-harness.js` era monolítico (989 líneas) difícil de mantener y testear. StreetMove ya había extraído la lógica en módulos reutilizables (`lib/modules/harness/`), pero el skeleton no los tenía.

### Solución Implementada

- **Módulos extraídos** en `lib/modules/harness/`: `runner.js` (process-tree-safe spawn), `status.js` (status.json I/O), `evidence.js` (evidence manifest + completion claim), `gates.js` (definición declarativa de gates), `validate.js` (orquestador), `types.js` (JSDoc types).
- **Checks** en `lib/modules/harness/checks/`: `artifacts.js` (artifact completeness), `features.js` (FEATURES.md consistency), `migrations.js` (migration journal check).
- **Risk policy** en `lib/policy/`: `risk-rules.js` (clasificación de riesgo por patrón de ruta, adaptado sin dominio StreetMove) + `risk-policy.ts` (tipos TypeScript).
- **Entry point**: `validate-harness.js` monolito se mantiene intacto por ahora (los módulos están listos para usar en refactor futuro).

### Archivos Creados

- `lib/modules/harness/runner.js`, `status.js`, `evidence.js`, `gates.js`, `validate.js`, `types.js`, `risk-policy.ts`
- `lib/modules/harness/checks/artifacts.js`, `features.js`, `migrations.js`, `index.js`
- `lib/policy/risk-rules.js`, `risk-policy.ts`

### Tests

- Harness validado con `--typecheck --lint --tests` PASS
- 204 unit tests passing; `npx tsc --noEmit` 0 errores

## ✨ Notification Inbox: UI del buzón de notificaciones (2026-09-16)

> status: released
> release: v0.3
> date: 2026-09-16
> change_id: notification-inbox
> module: ui
> tags: [notifications, inbox, ui, badge, dropdown]

### Problema

El mecanismo de notificaciones (engine, API, DB) existía pero no había UI para que el usuario viera sus notificaciones. Faltaba el inbox page, el badge en el header, el dropdown de preview y los filtros.

### Solución Implementada

- **`app/(app)/notifications/page.tsx`**: inbox completo con header "Marcar todo como leído", filtros (Todas/No leídas), lista con `notification-item`, "Cargar más" (cursor pagination), empty/loading/error states.
- **`components/notifications/notification-badge.tsx`**: badge del header con icono Bell + contador de no leídas (poll 30s via hook).
- **`components/notifications/notification-dropdown.tsx`**: dropdown con últimas 10 notificaciones, "Marcar todo como leído", "Ver todas" → `/notifications`.
- **`components/notifications/notification-item.tsx`**: card individual de notificación con icono, título, body, timestamp, estado read/unread.
- **`components/notifications/notification-filters.tsx`**: tabs "Todas" / "No leídas" con aria-selected.
- **`components/notifications/empty-state.tsx`**: BellOff + "Sin notificaciones" reutilizable.
- **`components/layout/header-with-notifications.tsx`**: wrapper client del header del área privada + badge.

### Archivos Modificados

- `app/(app)/notifications/page.tsx` (nuevo), `components/notifications/notification-badge.tsx` (nuevo), `components/notifications/notification-dropdown.tsx` (nuevo), `components/notifications/notification-item.tsx`, `components/notifications/notification-filters.tsx` (nuevo), `components/notifications/empty-state.tsx` (nuevo), `components/layout/header-with-notifications.tsx` (nuevo), `app/(app)/layout.tsx`

### Tests

- `tests/e2e/notifications.spec.ts`: sin sesión → redirect a `/login`; con sesión → heading "Notificaciones" visible.
- Suite completa: 247 tests passing; `npx tsc --noEmit` 0 errores; ESLint 0 errores.

### Variables de Entorno

Ninguna nueva.

## ✨ Push infrastructure: hooks + service worker + componentes de notificaciones (2026-09-16)

> status: released
> release: v0.3
> date: 2026-09-16
> change_id: push-infra-hooks-sw
> module: dashboard
> tags: [push, pwa, notifications, hooks, service-worker, ui]

### Problema

El mecanismo push (endpoints API, schema DB, engine) ya existía (I4), pero faltaba la capa client: hooks de suscripción/inbox, service worker estático y componentes de infraestructura (registro SW, soft prompt, preferencias). Sin esto el inbox y el badge del header (I5) no tienen de dónde leer estado.

### Solución Implementada

- **`hooks/use-push-subscription.ts`** (nuevo): detecta soporte (`PushManager`), obtiene VAPID key de `/api/user/push/vapid-key`, subscribe (SW ready → `PushManager.subscribe` → POST `/api/user/push/subscription`), unsubscribe (browser + DELETE por endpoint), maneja `pushsubscriptionchange` (re-subscribe o persiste `newSubscription`). Estado: `isPushSupported`, `isSubscribed`, `permission`, `loading`.
- **`hooks/use-notifications.ts`** (nuevo): inbox client con `fetchNotifications({category?, unread?, reset?})` paginado por cursor, `fetchUnreadCount()` con polling 30s + `visibilitychange`, `markAsRead(ids)` / `markAllAsRead()` (PATCH batch), `deleteNotification(id)` (DELETE soft), `fetchPreferences()` / `updatePreference(channel, category, enabled)`. Exporta `UseNotificationsReturn` y `NotificationItem`.
- **`public/sw.js`** (nuevo): SW estático minimalista — `push` (muestra notificación con data.title/body/url), `notificationclick` (focus + navegación + POST `/api/user/push/click` fire-and-forget), `pushsubscriptionchange` (re-subscribe).
- **`components/notifications/service-worker-registrar.tsx`** (nuevo): registra `/sw.js` con scope `/` solo en producción o localhost (nunca http remoto); limpia workers viejos de `/serwist/`.
- **`components/notifications/push-soft-prompt.tsx`** (nuevo): banner no intrusivo tras 2da interacción o 30s; respeta "no mostrar de nuevo" (localStorage) y cooldown 14d tras "Ahora no"; botones Activar / Ahora no / No mostrar de nuevo.
- **`components/notifications/preference-toggles.tsx`** (nuevo): toggles canal (inbox/push) × categoría (system/account/billing/marketing/social/custom) con `Switch` de shadcn/ui; default enabled=true.
- **`lib/notifications/priority.ts`**: exporta `TYPE_ICONS` para lookup estático (satisface `react-hooks/static-components`).
- **`components/notifications/notification-item.tsx`** (scaffold I5 previo): fix lint `static-components` (lookup estático en vez de `getNotificationIcon()` en render).
- **`components/notifications/notification-badge.tsx`** (nuevo): badge del header — icono Bell + contador de no leídas (poll 30s vía hook); sin no leídas solo icono; click abre el dropdown (Popover).
- **`components/notifications/notification-dropdown.tsx`** (nuevo): dropdown del header — últimas 10 notificaciones, "Marcar todo como leído", "Ver todas" → `/notifications`, empty state.
- **`components/notifications/notification-filters.tsx`** (nuevo): tabs "Todas" / "No leídas" (rol=tablist, aria-selected).
- **`components/notifications/empty-state.tsx`** (nuevo): BellOff + "Sin notificaciones" (muted), reutilizable.
- **`app/(app)/notifications/page.tsx`** (nuevo): inbox completo — header con "Marcar todo como leído", filtros, lista (notification-item), "Cargar más" (cursor), empty/loading/error states, layout `Section`.
- **`components/layout/header-with-notifications.tsx`** (nuevo): wrapper client del header del área privada + badge; usado por `app/(app)/layout.tsx` (server).

### Archivos Modificados

- `hooks/use-push-subscription.ts` (nuevo), `hooks/use-notifications.ts` (nuevo), `public/sw.js` (nuevo), `components/notifications/service-worker-registrar.tsx` (nuevo), `components/notifications/push-soft-prompt.tsx` (nuevo), `components/notifications/preference-toggles.tsx` (nuevo), `lib/notifications/priority.ts`, `components/notifications/notification-item.tsx`, `components/notifications/notification-badge.tsx` (nuevo), `components/notifications/notification-dropdown.tsx` (nuevo), `components/notifications/notification-filters.tsx` (nuevo), `components/notifications/empty-state.tsx` (nuevo), `app/(app)/notifications/page.tsx` (nuevo), `components/layout/header-with-notifications.tsx` (nuevo), `app/(app)/layout.tsx`

### Tests

- `tests/unit/hooks/use-push-subscription.test.ts` (nuevo): mock PushManager/Notification/fetch — soporte, suscripción existente, subscribe happy-path, permiso denegado, unsubscribe, listener pushsubscriptionchange.
- `tests/unit/hooks/use-notifications.test.ts` (nuevo): mock fetch — carga inicial, paginación con cursor, reset, markRead/markAllAsRead/deleteNotification, preferencias GET/PUT, polling 30s, visibilitychange.
- `tests/e2e/notifications.spec.ts` (nuevo): sin sesión → redirect a `/login`; con sesión (signIn Auth.js + SQL real) → heading "Notificaciones" visible.
- Suite completa: 247 tests passing; `npx tsc --noEmit` 0 errores; ESLint 0 errores.

### Variables de Entorno

- Ninguna nueva (usa `NEXT_PUBLIC_VAPID_PUBLIC_KEY` ya documentada).

## ✨ Sync StreetMove → skeleton: audit helpers push/notifications + env VAPID + fix-problems gates (2026-09-16)

> status: released
> release: v0.3
> date: 2026-09-16
> change_id: infra-sync-port
> module: infra
> tags: [sync, audit, push, notifications, env, workflow]

### Problema

El diff `eda408ce..HEAD` de StreetMove agrega helpers de auditoría genéricos para push/notifications, vars de entorno genéricas (VAPID, session TTL, TikTok pixel) y gates de confirmación al workflow fix-problems. El skeleton carecía de estos helpers y gates.

### Solución Implementada

- **Audit**: 7 helpers genéricos portados a `lib/audit/helpers.ts` — `auditPushSubscriptionCreated`, `auditPushSubscriptionRevoked`, `auditPushDirectSent`, `auditPushBroadcastSent`, `auditNotificationHidden`, `auditNotificationDeleted`, `auditBroadcastDeleted` (para feature I4 Push/notifications futura).
- **Env**: `.env.example` + `NEXT_PUBLIC_TIKTOK_PIXEL_ID`, `OPENCODE_ZEN_API_KEY`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `SESSION_ACCESS_TOKEN_TTL`.
- **Workflow**: `.opencode/commands/fix-problems.md` + sección 4.5 (entry FEATURES.md para fixes Tier M/L) + sección "Commit y Push" con gate de confirmación (nunca merge/push a main).

### Archivos Modificados

- `lib/audit/helpers.ts`, `.env.example`, `.opencode/commands/fix-problems.md`, `tests/unit/audit/helpers.test.ts`

### Tests

- `tests/unit/audit/helpers.test.ts` ampliado: 13 casos (7 nuevos helpers). Suite passing; `npx tsc --noEmit` 0 errores; ESLint 0 errores.

### Variables de Entorno

- `NEXT_PUBLIC_TIKTOK_PIXEL_ID`, `OPENCODE_ZEN_API_KEY`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `SESSION_ACCESS_TOKEN_TTL`

### SKIP (dominio StreetMove / ya portado)

- `schema.ts` (avatarUrl ya portado; pushPreferences/notificationCategory/refresh_tokens son dominio o I4 Push), queries/auth.ts `updateUserAvatar` (ya existe), queries/index.ts (sin queries/notifications en skeleton), `lib/db/index.ts` (max:5 ya existe), `lib/utils.ts` `formatDocumentBytes` (ya existe), `next.config.mjs` (CSP frame-src + remotePatterns blob ya portados; serwist SKIP), `scripts/migrate.ts` (verificación plan_type = dominio), `package.json` (test:mutation requiere stryker; serwist/web-push/blob = I4 Push), `lib/validations/notifications.ts` (módulo inexistente en skeleton), AGENTS.md (reglas ya presentes; entries version.ts/ROADMAP.md = release-process StreetMove).

## ✨ Sync StreetMove → skeleton: session_config + TTL configurable + sesiones persistentes (2026-09-16)

> status: released
> release: v0.3
> date: 2026-09-16
> change_id: auth-sync-port
> module: auth+db
> tags: [sync, security, session, ttl]

### Problema

El diff `eda408ce..HEAD` de StreetMove introduce TTL de sesión configurable (`session_config` + `getSessionConfig`) y cambia el patrón de sesión: JWT cookie long-lived (30 días) con la sesión DB como gate real (sliding window). El skeleton seguía con 15 min hardcodeados en dos puntos de `auth.ts`.

### Solución Implementada

- **DB**: tabla singleton `session_config` (`access_token_ttl` default 15) + migración `drizzle/0002_slippery_satana.sql` vía `db:generate`.
- **Queries**: `lib/db/queries/session-config.ts` (`getSessionConfig`/`updateSessionConfig`) con fallback env `SESSION_ACCESS_TOKEN_TTL` leído en call-time (no module-load) para testabilidad; export en lib/db/queries/index.ts.
- **auth.ts**: `validateCredentials` y sliding session del callback `jwt` leen el TTL de `session_config` con try-catch graceful (fallback 15 min si la tabla no existe). `session.maxAge` 15 min → 30 días (JWT cookie long-lived; el gate real es la sesión DB + sliding window).
- **Env**: `SESSION_ACCESS_TOKEN_TTL` documentada en `.env.example`.

### Archivos Modificados

- `lib/db/schema.ts`, `lib/db/queries/session-config.ts` (nuevo), `lib/db/queries/index.ts`, `auth.ts`, `.env.example`, `drizzle/0002_slippery_satana.sql` (nuevo)

### Tests

- `tests/unit/db/session-config.test.ts` (5 casos: fila existente, default 15, fallback env, update, upsert insert). Suite unit completa 171/171 passing; `npx tsc --noEmit` 0 errores.

### Variables de Entorno

- `SESSION_ACCESS_TOKEN_TTL` (minutos, default 15; la fila en `session_config` tiene prioridad)

### SKIP (dominio StreetMove / dead code)

- `stepUpVerifiedAt` + cookie `step_up_verified` (step-up auth inexistente en skeleton), `guardGamificationAccess` plan `TOTAL`, rutas gamification/rewards, `types/auth.ts` `avatarUrl` (ya portado).

## ✨ Push Notifications + Notification Inbox (genérico whitelabel) (2026-09-16)

> status: released
> release: v0.3
> date: 2026-09-16
> change_id: push-notifications
> module: api+db+ui
> tags: [push, pwa, notifications, inbox]

### Problema

El skeleton no tiene notificaciones push ni inbox. El sitio público (marketing CMS) no puede comunicarse con usuarios autenticados: no hay forma de avisar eventos de cuenta (bienvenida, email verificado), ni entregar mensajes in-app persistentes, ni habilitar/deshabilitar canales desde admin. StreetMove lo resolvió con ~40 archivos, 6 tablas DB y 13 endpoints, pero con lógica de dominio fitness que no aplica a proyectos whitelabel.

### Solución Propuesta (spec en `production_artifacts/2026-08-23-push-notifications/feature-spec.md`)

- **DB**: 4 tablas (`notifications`, `push_subscriptions`, `push_click_events`, `notification_preferences`) + 4 enums + índices; una migración Drizzle vía `db:generate`.
- **Engine**: `lib/notifications/engine.ts` (inbox-first + dedup por `groupId` + dispatch), `events.ts`, `priority.ts` (P1-P3), `triggers.ts` (2 ejemplos: `account.welcome`, `account.email_verified`).
- **Push**: `lib/push/sender.ts` (web-push + VAPID), `preferences.ts`, `push-log.ts`; `public/sw.js`; soft-prompt + SW registrar.
- **API**: 13 endpoints (user push: subscription/vapid-key/click; user notifications: list/batch/[id]/unread-count/preferences; admin: settings GET/PUT con auditoría).
- **UI**: badge, dropdown, item, filters, preference-toggles, inbox page `app/(app)/notifications`, admin page `app/admin/notifications`.
- **Deps**: `web-push` (^3.6.7) + `@types/web-push` (dev). **Env**: `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (server-only), `VAPID_SUBJECT`.

### Tests (requeridos)

- Unit: engine (dedup), priority, sender (404/410 → revoke), preferences, queries notifications/push, hooks.
- API: subscription, vapid-key, notifications, unread-count, preferences, admin settings — guard 401/403 + happy-path SQL real.
- E2E: `tests/e2e/notifications.spec.ts` (soft-prompt → subscribe → badge → dropdown → inbox → admin toggle).

### Out-of-Scope

Crons de dominio (plan-expiring, class-reminders), triggers fitness, rich push, email notifications, broadcast admin (v2), `push_notification_log`.

## ✨ Sync StreetMove → skeleton: hardening auth + T&C + avatar (data layer) (2026-08-21)

> status: released
> release: v0.2
> date: 2026-08-21
> change_id: streetmove-sync-port
> module: auth+db+api
> tags: [sync, security, terms, avatar]

### Problema

El skeleton está desincronizado del fuente StreetMove (SHA `82a4db38` vs última sync `eda408ce`). Entre los cambios no portados hay fixes de seguridad críticos F3/F4: `bcrypt.compare()` lanza excepción con hashes corruptos/no-bcrypt, rompiendo el login (CredentialsSignin) en vez de devolver credenciales inválidas. El fuente también incorpora capacidades genéricas whitelabel que el skeleton necesita: avatar de perfil (capa de datos), Terms & Conditions versionados, pooling `max: 5`, formateador de bytes y reglas de trabajo de migraciones/.env.

### Solución Propuesta (spec en `production_artifacts/2026-08-21-streetmove-sync-port/feature-spec.md`)

- **Auth hardening (crítico)**: nuevo `lib/auth/password.ts` (`isBcryptHash` + `comparePassword`, nunca lanza); `auth.ts` aplica F3/F4, propaga `avatarUrl` en JWT/session y check `requiresTermsAcceptance` graceful (mapping `phone`).
- **DB**: `users.avatar_url` + tablas `terms_versions`/`user_terms_acceptance` + relations; migración Drizzle; `lib/db/queries/terms.ts`; `updateUserAvatar()`. SKIP `planType 'TOTAL'` y `user_documents`.
- **Auditoría**: `auditAvatarUploaded/Deleted`, `auditTermsAccepted`, `auditTermsVersionPublished`.
- **Types**: `avatarUrl?` + `requiresTermsAcceptance?` en next-auth.d.ts y auth.ts.
- **Infra menor**: `pool max: 5`, `formatDocumentBytes()`, `.nvmrc`, `jest.config.js`.
- **Docs/config**: reglas "verificar columnas tras migrar" y "nunca sobrescribir .env.local"; `.env.example` merge LOOP_*; `date-utils` solo `getIsoDayOfWeek`.
- **Deps**: `@tiptap/*` + `dompurify` (rich text + XSS sanitize blog CMS).

### Solución Implementada (release v0.2 — APROBADO por @qa-release 2026-08-23)

- **Auth hardening F3/F4**: `lib/auth/password.ts` (`isBcryptHash` + `comparePassword`, nunca lanza); `auth.ts` aplica F3/F4, propaga `avatarUrl` en JWT/session y check `requiresTermsAcceptance` graceful.
- **DB**: `users.avatar_url` + tablas `terms_versions`/`user_terms_acceptance` + relations; migración `drizzle/0001_romantic_gambit.sql` (generada, pendiente de aplicar con DATABASE_URL); `lib/db/queries/terms.ts`; `updateUserAvatar()`.
- **Auditoría**: `auditAvatarUploaded/Deleted`, `auditTermsAccepted`, `auditTermsVersionPublished`.
- **Infra menor**: `pool max: 5`, `formatDocumentBytes()`, `.nvmrc`, `jest.config.js`.
- **Fix de test infra**: `playwright.config.ts` testDir "tests/e2e" → "tests" + testMatch "**/*.spec.ts" (descubre `tests/api/`; 38 fallos latentes saneados con server probe).
- **API tests auth creados**: `tests/api/auth/signin-guard.spec.ts` (400/401 + no-session) y `signin-happy.spec.ts` (SQL real + auditoría LOGIN + cleanup), con helper `helpers.ts` (serverUp + uniqueIp anti-rate-limit).

### Archivos Modificados (plan)

- `lib/auth/password.ts` (nuevo), `lib/db/queries/terms.ts` (nuevo)
- `auth.ts`, `lib/db/schema.ts`, `lib/db/queries/auth.ts`, `lib/db/queries/index.ts`, `lib/audit/helpers.ts`
- `types/next-auth.d.ts`, `types/auth.ts`, `lib/db/index.ts`, `lib/utils.ts`
- `.nvmrc`, `jest.config.js`, `AGENTS.md`, `.agents/agents.md`, `.env.example`, `lib/date-utils.ts`, `lib/api-docs/spec.ts`, `package.json`
- `drizzle/*` (migración)

### Tests (requeridos)

- `tests/unit/auth/password.test.ts` — isBcryptHash/comparePassword (hash corrupto, válido, null).
- `tests/unit/db/terms.test.ts` — requiresTermsAcceptance (is_current/is_blocking, aceptación).
- `tests/unit/audit/helpers.test.ts` — avatar + terms auditors.
- `tests/unit/` — updateUserAvatar, formatDocumentBytes, callbacks JWT/session.
- `tests/api/auth/` — 401 guard (hash corrupto) + happy-path login con SQL real. **Creados**: `signin-guard.spec.ts`, `signin-happy.spec.ts`, `helpers.ts` (re-validación iteración 2: 9/9 ACs PASS).

### Variables de Entorno

- `.env.example`: `LOOP_METRICS_FILE`, `LOOP_TIMERS_FILE`, `LOOP_REWORK_THRESHOLD` (merge). Mantiene `APP_TIMEZONE`.

## ✨ Harness Sync: mejoras genéricas desde StreetMove (2026-08-02)

> status: released
> release: v0.2
> date: 2026-08-02
> change_id: 2026-08-02-harness-improvements
> module: api
> tags: [harness, coverage, ci, tests, tooling]

### Problema

El skeleton se mantiene sincronizado con el harness de StreetMove (proyecto fuente). Al comparar el fuente con la última sync (`d2a8cb2b`), aparecieron mejoras genéricas del harness no portadas: gate de cobertura con baseline por módulo, baseline de cantidad de tests, fallback a `gh` CLI en el script de espera de CI, declaración de `engines`/`packageManager`, y una plantilla de hoja de trabajo retomable para tareas interrumpibles.

### Solución Implementada

- **Gate `--coverage`**: amplía el radar de cobertura a `app/api/`, `components/` y `hooks/` (antes solo `lib/`) y detecta regresiones >3% por módulo contra `.validation/coverage-baseline.json`. Usa `jest.coverage.config.js` (sin thresholds duros) y reporta baseline forward-looking.
- **Baseline de tests**: `validate-harness.js` registra el conteo de tests en `.validation/baseline.json` y expone `test_coverage_delta` en `.validation/status.json`. Comando de unit tests con `pipefail` + `maxBuffer` 64MB.
- **Fallback `gh` CLI**: `wait-for-ci.js` intenta `gh api` cuando GitHub API devuelve 401/403/404 sin token (repos privados autenticados vía `gh auth login`).
- **`engines`/`packageManager`** en `package.json` (node >=22, pnpm >=9).
- **`.agents/templates/task-worksheet.md`**: plantilla para tareas interrumpibles (timeout/contexto) — qué se hizo, qué queda, cómo validar. Adaptada al whitelabel (sin gates AOSE del fuente).
- **Regla de cobertura** documentada en `AGENTS.md` y `.agents/agents.md`: no reducir cobertura del módulo afectado >3% sin justificación.

### Archivos Modificados

- `scripts/validate-harness.js`
- `scripts/wait-for-ci.js`
- `jest.coverage.config.js` (nuevo)
- `package.json`
- `.agents/templates/task-worksheet.md` (nuevo)
- `AGENTS.md`
- `.agents/agents.md`
- `tests/unit/wait-for-ci.test.ts` (nuevo)
- `tests/unit/harness-baseline.test.ts` (nuevo)
- `production_artifacts/2026-08-02-harness-improvements/sync-report.md`

### Tests

- `tests/unit/wait-for-ci.test.ts` — 22 tests (fallback gh CLI + regresión de API checks).
- `tests/unit/harness-baseline.test.ts` — 10 tests (extractTestCount, delta de tests, regresión de cobertura).

### Variables de Entorno

Ninguna nueva.

## ✨ Marketing CMS: páginas de marketing genéricas editables desde admin (2026-08-08)

> status: released
> release: v0.1
> date: 2026-08-08
> change_id: marketing-cms
> module: admin+api+db+ui
> tags: [cms, marketing, cache, admin, migration]

### Problema

El sitio público del skeleton es solo placeholders (login, register, home estática). Cada cliente whitelabel necesita landing pages, blog, catálogo y páginas informativas editables sin tocar código, y no existe CMS, layout público (header/footer) ni tablas de contenido de marketing.

### Cambios de DB Implementados (Fase 1 · @db-engineer, 2026-08-09)

- **Schema**: +2 enums (`marketing_status`, `marketing_block_type`), +6 tablas (`marketing_pages`, `marketing_sections`, `marketing_posts`, `marketing_products`, `marketing_categories`, `marketing_settings`), relations Drizzle, índices `(page_id, sort_order)` y `(category_id)`, FK sections→pages `onDelete cascade`, products→categories `onDelete set null`, slugs UNIQUE.
- **Migración**: `drizzle/0000_narrow_puff_adder.sql` generada con `pnpm run db:generate` (baseline completo del repo: 10 tablas). drizzle/meta/_journal.json cronológico (idx 0). Sin SQL a mano ni custom SQL.
- **Queries**: `lib/db/queries/marketing/` (pages, sections, posts, products, categories, settings) — puras sin caché; `getPageBySlug` batched (sin N+1); `reorderSections` batch con paso 1024; productos con left join a categoría; `price` documentado como string (numeric pg).
- **Tests unit**: `tests/unit/marketing/schema.test.ts` + `queries.test.ts` — 44 tests verdes.
- Docs: `production_artifacts/2026-08-08-marketing-cms/db-plan.md`, `migration-notes.md`.

### Solución Propuesta (spec en `production_artifacts/2026-08-08-marketing-cms/feature-spec.md`)

- 6 tablas nuevas (`marketing_pages`, `marketing_sections`, `marketing_posts`, `marketing_products`, `marketing_categories`, `marketing_settings`) con 10 block types (hero, features_grid, pricing, testimonials, cta_banner, faq, contact_form, stats, product_grid, blog_list) validados con Zod.
- Rutas públicas renderizadas desde DB con `unstable_cache` + `revalidateTag` (tags `pages:${slug}`, `posts`, `products`, `settings`, `navigation`; TTL fallback 300s).
- Admin panel `/admin/marketing/` (pages + editor de secciones con reorder, blog, products + categories, settings) protegido con `validateAdmin` + auditoría.
- Cero dependencias nuevas (Next.js nativo + Drizzle + UI kit existente).

### Archivos Modificados (plan)

- `lib/db/schema.ts`, `lib/db/queries/` — tablas y queries marketing
- `lib/marketing/` — schemas Zod, cache helpers, reserved-slugs
- `app/(public)/layout.tsx`, `app/(public)/page.tsx`, `app/(public)/blog/*`, `app/(public)/shop/*`, `app/(public)/[slug]/page.tsx`
- `components/marketing/blocks/*` — 10 componentes de bloque
- `app/api/public/*`, `app/api/admin/marketing/*`
- `app/admin/marketing/*` — CRUD UI

### Tests (plan)

- `tests/unit/marketing/` — schemas Zod, queries, cache/revalidate, slugs reservados, reorder
- `tests/api/admin/marketing/` — guards 401/403
- `tests/api/*-happy.spec.ts` — happy-path con SQL real por endpoint
- `tests/e2e/` — 1 público (home desde DB + navegación) + 1 admin (crear/publicar/verificar)

### Cambios de App/Dashboard Implementados (Fase 2-3 · @app-engineer, 2026-08-09)

- **Schemas Zod** (`lib/marketing/schemas/`): 10 block types + entidades (page/post/product/category/settings/contact). Anti-XSS: se prohíben esquemas `javascript:`/`data:`/`vbscript:` en href e imágenes (solo http(s)); `parseBlockConfig` para validación/registry.
- **Cache** (`lib/marketing/cache.ts`): `unstable_cache` + tags (`pages:${slug}`, `posts`, `products`, `settings`, `navigation`) + TTL 300s; `invalidateForEntity` y `revalidateMarketing` (firma Next 16 `revalidateTag(tag, { expire })`).
- **Reserved slugs**: `lib/marketing/reserved-slugs.ts` (login, register, admin, api, blog, shop, dashboard, settings, home) + `isReservedSlug()`.
- **UI wrappers**: `aspect-ratio`, `separator`, `navigation-menu` (Radix) y `carousel` (embla, accesible, con `orientation` en contexto).
- **10 blocks** (`components/marketing/blocks/`): hero, features_grid, pricing, testimonials (carousel), cta_banner, faq, contact_form (client, POST `/api/public/contact`), stats, product_grid y blog_list (client, consumen la API pública cacheada para poder renderizarse también en el preview admin con un solo renderer). Estados loading/empty/error (`block-states.tsx`); error en preview admin con `showErrors`.
- **Layout público** (`components/layout/`): `header.tsx` (client, nav desktop con navigation-menu + drawer móvil vaul, fallback mínimo si CMS vacío), `footer.tsx`, `nav-menu.tsx`.
- **Rutas públicas**: `app/(public)/layout.tsx` con header/footer dinámicos desde `getCachedNavigation`; page.tsx renderiza `home` desde DB con fallback al hero estático; app/(public)/[slug]/page.tsx (reserved → notFound + `generateMetadata`); app/(public)/blog/page.tsx, app/(public)/blog/[slug]/page.tsx (contenido tipográfico validado con Zod), app/(public)/shop/page.tsx, app/(public)/shop/[slug]/page.tsx; `loading.tsx` con `BlockSkeleton`.
- **API pública** (`app/api/public/`): `pages/[slug]`, `posts`, `posts/[slug]`, `products`, `products/[slug]`, `settings/navigation` (GET cacheadas con `Cache-Control: public, s-maxage=300`) y `contact` (POST, Zod + rate limit `checkPublicRateLimit`).
- **Seed local**: `scripts/seed-marketing.ts` (`pnpm run seed:marketing`) — home publicada con 4 secciones, settings, categoría + 2 productos, 2 posts.
- **API docs**: `lib/api-docs/paths/public-marketing.ts` + lib/api-docs/schemas/marketing.ts compuestos en `spec.ts` (tag `Marketing Public`).

### Tests (Fase 2-3)

- `tests/unit/marketing/schemas.test.ts` — 10 blockTypes válidos/inválidos + entidades + anti-XSS (47 tests con cache.test.ts)
- `tests/unit/marketing/cache.test.ts` — tags/TTL correctos, `invalidateForEntity`, `revalidateMarketing`, defaults de navigation
- `tests/api/public/marketing-happy.spec.ts` — happy-path con SQL real de endpoints públicos (requiere seed + servidor; data-dependent tests se skipean si no hay seed)

### Cambios de Admin Implementados (Fase 4 · @admin-engineer, 2026-08-09)

- **API admin** (`app/api/admin/marketing/`, 12 rutas): CRUD de `pages`, `pages/[id]` (con secciones), `sections` (POST add / PUT reorder con paso 1024), `sections/[sectionId]` (PATCH/DELETE), `blog`, `blog/[id]`, `products`, `products/[id]`, `categories`, `categories/[id]`, `settings` (GET/PATCH upsert por key), `revalidate` (tags whitelist). Todas con `guardAdmin` server-side + auditoría (`auditCreate/Update/Delete`, `auditAdminAction` para revalidate) + Zod en body + `invalidateForEntity`/`revalidateMarketing` tras mutaciones.
- **Home guard**: no renombrar ni borrar la página `home` publicada si es la única publicada (400).
- **Config de bloque validada** contra `BLOCK_TYPE_REGISTRY` en POST/PATCH de secciones (400 si shape inválido).
- **Slug checks**: reservados (`isReservedSlug` → 400) y duplicados (409).
- **Admin UI** (`app/admin/marketing/` + `components/admin/marketing/`): layout con sidebar (Pages/Blog/Products/Categories/Settings), listados con Table + Badge estado + publish/unpublish + AlertDialog delete; Stack Builder de página (Tabs Editar/Preview, preview con `<BlockRenderer showErrors>`), `section-stack` con DnD nativo HTML5 + botones up/down, `section-editor` + `section-type-forms/` (10 forms por blockType sobre primitivas compartidas), `post-editor` (bloques heading/paragraph/list), `product-editor` (categorías en Select), `category-manager`, `settings-form` (siteName/logo/navLinks/footerLinks). Feedback con Sonner.
- **Hook** `hooks/use-admin-fetch.ts`: fetch con loading/error/reload compliant con `react-hooks/set-state-in-effect`.
- **API docs**: `lib/api-docs/paths/admin-marketing.ts` (14 paths) + schemas admin en lib/api-docs/schemas/marketing.ts, compuestos en `spec.ts` con tag `Marketing Admin`.

### Tests (Fase 4)

- `tests/api/admin/marketing/guard.spec.ts` — 401 (sin sesión) y 403 (sesión USER) en los 26 endpoints admin
- `tests/api/admin/marketing/pages-happy.spec.ts` — CRUD páginas + secciones + reorder + home guard + 409/400 + revalidate (SQL real)
- `tests/api/admin/marketing/blog-happy.spec.ts` — CRUD posts + content inválido 400 + 409 (SQL real)
- `tests/api/admin/marketing/products-happy.spec.ts` — CRUD categorías + productos + FK SET NULL al borrar categoría (SQL real)
- Helper `tests/api/admin/marketing/helpers.ts` — crea usuarios ADMIN/USER (bcrypt+pg), sesión Auth.js (csrf+callback), cleanup hermético por test

### Variables de Entorno

Ninguna nueva.

### QA Release (2026-08-09 · @qa-release) — ⚠️ REJECTED

> Validación en `production_artifacts/2026-08-08-marketing-cms/release-report.md`, `test-matrix.md`, `acceptance-criteria.md`.

- **AC PASS**: AC1 DB+unit tests (88 unit marketing, 123 total verdes), AC2 API pública+caché (unstable_cache + tags + TTL 300), AC3 API admin protegida (guardAdmin + auditoría + Zod, 12 rutas), AC6 invalidación (revalidateTag + revalidate manual).
- **AC FAIL**: AC4 rutas públicas sin E2E (`tests/e2e/` vacío), AC5 admin panel sin E2E admin, AC7 contact sin test 429 rate limit, AC8 build falla en prerender público sin `DATABASE_URL` (layout introdujo dependencia de DB en build para páginas antes estáticas; `RESEND_API_KEY` es fallo pre-existente del baseline auth).
- **Cobertura**: lib 93.9%, gate `--coverage` PASS (sin regresión >3%).
- **Acciones para aprobar**: crear `tests/e2e/marketing-public.spec.ts` + `marketing-admin.spec.ts`, test 429 en contact, opcional fallback del layout si DB no responde, y re-ejecutar harness `--all` con `DATABASE_URL` real (api_integration).

## ✨ API endpoints push notifications + inbox (2026-09-16)

> status: released
> release: v0.3
> date: 2026-09-16
> change_id: push-notifications
> module: api
> tags: [push, notifications, inbox, api, admin]

### Problema

El skeleton no tenía endpoints para push subscriptions (Web Push/VAPID), inbox de notificaciones ni settings globales. El diseño (`push-notifications-design.md` §4) define 13 endpoints contract-first; faltaba la capa API.

### Solución Implementada

- **User push** (guardUser + ACTIVE explícito): `GET /api/user/push/vapid-key` (200 `{publicKey}`, 503 controlado si VAPID no configurado), `POST/DELETE /api/user/push/subscription` (upsert por userId+endpoint / revoke, rate limit por IP, auditoría push), `POST /api/user/push/click` (CTR, rate limit).
- **User notifications** (guardUser + ACTIVE): `GET /api/user/notifications` (cursor pagination + filtros category/unread + `{items,nextCursor,unread}`), `PATCH` batch mark-read, `PATCH/DELETE /api/user/notifications/[id]` (mark single / soft delete + audit NOTIFICATION_HIDDEN), `GET unread-count`, `GET/PUT preferences` (upsert UNIQUE userId+channel+category).
- **Admin** (guardAdmin + auditoría): `GET/PUT /api/admin/notifications/settings` — toggles `pushEnabled`/`inboxEnabled` persistidos en `marketing_settings` (keys `notifications.*`), default pushEnabled = VAPID configurado, revalidateTag(`settings`).
- **Queries nuevas** en `lib/db/queries/notifications.ts`: `setNotificationsRead` (batch read/unread), `getNotificationPreferences`, `upsertNotificationPreference`.
- **Validaciones** `lib/validations/notifications.ts`: subscribe, unsubscribe, click, query, markRead, markSingleRead, params uuid, preference, admin settings.
- **api-docs**: 13 endpoints en `lib/api-docs/paths/notifications.ts` + schemas en lib/api-docs/schemas/notifications.ts.

### Archivos Modificados

- app/api/user/push/vapid-key/route.ts, app/api/user/push/subscription/route.ts, app/api/user/push/click/route.ts (nuevos)
- `app/api/user/notifications/route.ts`, `app/api/user/notifications/[id]/route.ts`, app/api/user/notifications/unread-count/route.ts, app/api/user/notifications/preferences/route.ts (nuevos)
- `app/api/admin/notifications/settings/route.ts` (nuevo)
- `lib/validations/notifications.ts` (nuevo), `lib/db/queries/notifications.ts` (3 queries nuevas)
- `lib/api-docs/paths/notifications.ts`, `lib/api-docs/schemas/notifications.ts`, `lib/api-docs/spec.ts`

### Tests

- `tests/api/user/notifications.spec.ts` — 401 sin sesión (5 endpoints) + happy-path SQL real (lista, unread-count, mark-read, soft-delete, preferencias) con skip graceful sin DB.
- `tests/api/admin/notifications/settings-guard.spec.ts` + `settings-happy.spec.ts` (antes `settings.spec.ts`; 401/403 + PUT happy-path con auditoría, skip graceful sin DB).
- Suite unit 231 tests passing; `npx tsc --noEmit` 0 errores; ESLint 0 errores.

### Variables de Entorno

- `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (ya documentadas en `.env.example`; `vapid-key` devuelve 503 si faltan)

## ✨ P0 harness debt fixes: loop-metrics, api-integration, Sentry client (2026-10-28)

> status: released
> release: v0.2
> date: 2026-10-28
> change_id: 2026-10-28-p0-debt-fixes
> module: infra
> tags: [harness, scripts, debt]

### Problema

Cinco deudas P0 en el harness de validación: (1) el gate `--loop-metrics` no tenía CLI que produjera `.validation/loop-metrics.json` (CI ya lo subía con `if-no-files-found: ignore`); (2) `check-api-integration.js` escaneaba dirs fijos heredados de StreetMove (`tests/api/student` inexistente) con regex guard errónea (`toBe(4` contaba 400/404/429 como guards); (3) `sentry.client.config.ts` ausente — los errores de browser nunca se enviaban pese a tener el SDK y el webpack plugin instalados; (4) `tests/api/e2e/` directorio huérfano vacío y `@qa-validator` sin documentar en los AGENTS; (5) divergencia de docs en el CLI de Loop Engineering.

### Solución Implementada

- **`scripts/loop-metrics.js`** (nuevo): CLI `--start/--finish/--record/--report/--reset/--help` con persistencia en `.validation/loop-metrics.json` (schema super-set del consumido por el gate) y timers en `.validation/loop-timers.json`; env overrides `LOOP_METRICS_FILE`/`LOOP_TIMERS_FILE`; fix de mkdir `path.dirname(METRICS_FILE)` para que los overrides funcionen.
- **`lib/modules/harness/validate.js`**: fix de 1 línea — la rama pass de `checkLoopMetrics` ya no empuja `loop_metrics` a `warning_gates` (antes quedaba warning permanente incluso al pasar).
- **`lib/modules/harness/api-integration.js`** (nuevo) + **`scripts/check-api-integration.js`** (rewrite): descubrimiento recursivo de `*.spec.ts` bajo `API_TESTS_ROOT` (default `tests/api`), regex guard corregida a `401/403`, exención por convención de basenames `/guard/i`, umbral estricto `> 0.8`.
- **O1**: el spec mixto de admin notification settings partido en `settings-guard.spec.ts` + `settings-happy.spec.ts` (convención guard/happy pairing; 0 lógica nueva).
- **Sentry**: nuevo `sentry.client.config.ts` (mirror del server, auto-inyectado por webpack v9, sin doble init) + runtime guard `NEXT_RUNTIME === "nodejs"` en `instrumentation.ts`.
- **Docs/limpieza**: borrado `tests/api/e2e/` (vacío); nueva sección `@qa-validator` en `AGENTS.md` y `.agents/agents.md` (sync byte a byte); sección Loop Engineering unificada al CLI completo en ambos docs.

### Archivos Modificados

- `scripts/loop-metrics.js` (nuevo), `scripts/check-api-integration.js` (rewrite CJS wrapper)
- `lib/modules/harness/api-integration.js` (nuevo), `lib/modules/harness/validate.js` (1 línea)
- `sentry.client.config.ts` (nuevo), `instrumentation.ts` (runtime guard)
- `tests/api/admin/notifications/settings-guard.spec.ts` y `settings-happy.spec.ts` (split; `settings.spec.ts` eliminado), `tests/api/e2e/` (borrado)
- `AGENTS.md`, `.agents/agents.md` (@qa-validator + Loop Engineering unificado)
- `.env.example` (`# SENTRY_AUTH_TOKEN=` comentada)

### Tests

- `tests/unit/loop-metrics.test.ts` — 22 tests (parseArgs, recordEvent, timers, buildReport, JSON corrupto, exit codes CLI, schema compatible con el gate).
- `tests/unit/check-api-integration.test.ts` — 13 tests (descubrimiento recursivo, regex 401/403 sin 400/404/429, umbral estricto, exención `/guard/i`, CLI exit codes).
- Suite unit completa pasando; `npx tsc --noEmit` 0 errores; ESLint 0 errores; `node scripts/check-api-integration.js` exit 0 con el árbol real.

### Variables de Entorno

Ninguna nueva requerida. Única adición documental: `# SENTRY_AUTH_TOKEN=` (comentada; ya era consumida por `next.config.mjs`).

## ✨ Fase B — Roles extendidos y matriz de capacidades (2026-10-28)

> status: released
> release: v0.2
> date: 2026-10-28
> change_id: 2026-10-28-roles-capabilities
> module: auth
> tags: [auth, roles, migration, api]

### Problema

El rol `EDITOR` no existía: el enum `user_role` tenía solo `USER|ADMIN|SUPER_ADMIN` y la autorización se basaba en `isAdminRole()` con acceso binario al back-office. No había forma de dar acceso al panel/contenido de marketing sin conceder también settings, notificaciones y otras capacidades de administración. La matriz rol→capacidad no existía como fuente única de verdad.

### Solución Implementada

- **DB (C1)**: enum `user_role` extendido a 4 valores (`USER|ADMIN|SUPER_ADMIN|EDITOR`) + `lib/db/queries/users.ts` (`countSuperAdmins`); migración `drizzle/0004_omniscient_sunfire.sql` generada con `db:generate`.
- **Auth (C2)**: `lib/auth/role-utils.ts` con `Capability` (8 capabilities), `hasCapability`, `isAdminRole`, `canAssignRole`, `wouldSelfDemote`, `wouldDemoteLastSuperAdmin`; `lib/auth/admin-guard.ts` con guards parametrizados `validateAdmin(capability)` / `guardAdmin(session, capability)` (default retrocompatible `admin.access`); principio "no comparar `role === '...'" documentado en AGENTS.md/ARCHITECTURE.md.
- **Call-sites (C3)**: capability explícita en los 5 call-sites de los 3 handlers no-content: `GET/PATCH /api/admin/marketing/settings` (`marketing.settings`), `POST /api/admin/marketing/revalidate` (`marketing.settings`), `GET/PUT /api/admin/notifications/settings` (`notifications.manage`). Los 37 handlers CRUD de contenido marketing quedan con default `admin.access` por diseño (mismo set de roles que `marketing.content`: SUPER_ADMIN|ADMIN|EDITOR).
- `lib/auth/protected-routes.ts`: capability declarada por ruta como referencia de implementación.

### Archivos Modificados

- `lib/db/schema.ts`, `lib/db/queries/users.ts` (nuevo), `lib/db/queries/index.ts`, `drizzle/0004_omniscient_sunfire.sql` + `drizzle/meta/*` (nuevos)
- `lib/auth/role-utils.ts`, `lib/auth/admin-guard.ts`, `lib/auth/protected-routes.ts`
- `app/api/admin/marketing/settings/route.ts`, `app/api/admin/marketing/revalidate/route.ts`, `app/api/admin/notifications/settings/route.ts` (capability explícita)
- `tests/api/admin/marketing/guard.spec.ts`, `tests/api/admin/marketing/helpers.ts` (createUser con role parametrizable)
- `ARCHITECTURE.md` (matriz de capacidades), `AGENTS.md` (principio role-utils)

### Tests

- Unit (C2): `tests/unit/auth/role-utils.test.ts`, `tests/unit/auth/admin-guard.test.ts`, `tests/unit/db/users-role.test.ts` — matriz, guards con capability, default retrocompat.
- API (C2/C3): `tests/api/admin/marketing/guard.spec.ts` (+bloque EDITOR 403 en settings/revalidate), `tests/api/admin/notifications/settings-guard.spec.ts` (+EDITOR 403), `settings-happy.spec.ts` (ADMIN happy-path SQL real). Los tests EDITOR requieren migración 0004 aplicada; skipean limpio sin `DATABASE_URL`.

### Pendientes de DB

- **Migración `0004_omniscient_sunfire.sql` sin aplicar**: requiere `DATABASE_URL` (Neon). Tras aplicar, verificar con `SELECT enum_range(NULL::user_role)` = `{USER,ADMIN,SUPER_ADMIN,EDITOR}`. Hasta entonces, los API tests EDITOR-403 no pueden ejecutarse contra DB real (skipean limpio).

### Variables de Entorno

Ninguna nueva.
