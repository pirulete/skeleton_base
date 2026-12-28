# Patrones Recurrentes Detectados

> Este archivo se actualiza automáticamente después de cada `/fix-problems` o `/fix-failing-test`.
> El orquestador consulta este archivo antes de cada fix para detectar patrones conocidos.

## Formato de entrada

```markdown
### <nombre-del-patron>
- **Síntoma:** Descripción del error visible
- **Causa raíz:** Qué lo provoca
- **Fix:** Solución aplicada
- **Archivos afectados:** Lista de archivos donde aparece
- **Primera detección:** YYYY-MM-DD
- **Ocurrencias:** N
- **Última vez:** YYYY-MM-DD
```

---

## Patrones Detectados

<!-- Los patrones se agregan automáticamente aquí después de cada fix. -->

### zod v4: `.partial()` inyecta `.default()` de keys ausentes (regresión de upgrade)

- **Síntoma:** Tests de schemas fallan con `Object {}` vs `Object { "navLinks": [], ... }`; en runtime un PATCH parcial escribiría valores default no pedidos (páginas `status:"draft"` → despublicadas, settings con `navLinks/footerLinks` → borrados).
- **Causa raíz:** Al migrar zod v3→v4, `.partial()` ya NO suprime los `.default()` internos (v3 los anulaba al envolver el campo en `ZodOptional`; v4 los sigue aplicando para keys ausentes). Cualquier `XSchema.partial()` donde el schema base tenga `.default()` queda corrupto para PATCH.
- **Fix:** Helper `partialUpdate(schema)` en `lib/marketing/schemas/entities.ts` que hace `field instanceof z.ZodDefault ? field.unwrap() : field` sobre el shape ANTES de `.partial()` — único punto de verdad para todos los `*UpdateSchema`. Consumidores PATCH importan `XUpdateSchema` (nunca hacer `.partial()` directo). Guard: bloque `describe("O6")` en `tests/unit/marketing/schemas.test.ts`.
- **Archivos afectados:** `lib/marketing/schemas/entities.ts` (5 `*UpdateSchema`: page/post/product/category/settings), `app/api/admin/marketing/settings/route.ts`.
- **Primera detección:** 2026-11-11
- **Ocurrencias:** 1
- **Última vez:** 2026-11-11

### zod v4: `ZodError.errors` eliminado (retorna `undefined` silencioso)

- **Síntoma:** Respuestas 400 con `details: undefined` (el campo desaparece del JSON) sin ningún error visible — fallo silencioso, no excepción.
- **Causa raíz:** En zod v4 el getter `.errors` de `ZodError` fue eliminado; solo existe `.issues`. En v3 eran alias. El acceso `error.errors` en v4 retorna `undefined` (no lanza).
- **Fix:** Codemod `error.errors` → `error.issues` (compatible con v3 y v4). Guard: `tests/unit/zod-v4-regression-guard.test.ts` falla si reaparece el accessor.
- **Archivos afectados:** 60 archivos (58 route handlers en `app/api/**` + 2 componentes admin).
- **Primera detección:** 2026-11-11
- **Ocurrencias:** 1
- **Última vez:** 2026-11-11

### Auth.js: subrutas alcanzables sin pasar por el preflight (brute-force bypass)

- **Síntoma:** Brute-force de credenciales ilimitado por IP pese a existir rate-limit y `failedAttempts→LOCKED`.
- **Causa raíz:** El rate-limit/lockout vive en el route preflight (`/api/auth/signin`), pero `app/api/auth/[...nextauth]/route.ts` era `{GET,POST} = handlers` crudo: cualquier cliente puede pegar directo a `/api/auth/callback/credentials`.
- **Fix:** Wrapper `POST` que aplica `checkAuthRateLimit(request, "credentials")` **solo** a `/callback/credentials` y delega el resto de subrutas Auth.js (session, csrf, signout…) sin límite para no romper flujos. **Obligatorio**: los tests que hacen `signIn` deben mandar una IP única (`x-forwarded-for`) o agotan el bucket `unknown` compartido.
- **Archivos afectados:** `app/api/auth/[...nextauth]/route.ts`, `lib/rate-limit.ts` (bucket `credentials`), `tests/api/admin/marketing/helpers.ts` (`signIn`), specs E2E con login real vía UI.
- **Primera detección:** 2026-12-26
- **Ocurrencias:** 1
- **Última vez:** 2026-12-26

### Password reset sin validación server-side del OTP (account takeover)

- **Síntoma:** Con solo el email de una víctima se cambia su contraseña vía `POST /api/auth/forgot-password` o `/reset-password` (el flujo UI muestra código pero el API no lo exige).
- **Causa raíz:** El route aceptaba `{email, newPassword, confirmPassword}` y ejecutaba `updateUserPassword()` directo; `verify-reset-code` solo hacía pre-check (y encima borraba el código, dejando al flujo legítimo sin él).
- **Fix:** `forgot-password` = email-only **`.strict()`** (cero mutación, solo envía código); `reset-password` = único punto que aplica la contraseña y **exige `code`**, validado contra `email_verifications` ANTES de hashear y consumido (uso único). Guard: `tests/api/auth/reset-password-guard.spec.ts` (forgot con password extra → 400, reset sin code → 400).
- **Archivos afectados:** `app/api/auth/{forgot-password,reset-password,verify-reset-code}/route.ts`, `lib/auth/schemas.ts`, `components/auth/{forgot-password,reset-password}-form.tsx`.
- **Primera detección:** 2026-12-26
- **Ocurrencias:** 1
- **Última vez:** 2026-12-26

### vaul `Drawer.Content` en server render → `document is not defined` (500 en SSR)

- **Síntoma:** 500 en `/` y `/login` en cuanto el CMS tiene `navLinks` (con seed vacío no se manifiesta).
- **Causa raíz:** `Drawer.Content` de vaul ejecuta `document.body` en render (`useScaleBackground`); en RSC/SSR no hay `document`. `Drawer.Root`/`Trigger` sí son seguros.
- **Fix:** Gate `mounted = useSyncExternalStore(noopSubscribe, () => true, () => false)` (server-snapshot `false`) alrededor SOLO de `Drawer.Content`. Guard: `tests/unit/header-ssr.test.tsx` (corre en env `node` sin `document` y reproduce el `ReferenceError` sin el fix).
- **Archivos afectados:** `components/layout/header.tsx` (cualquier componente con vaul montado en server render).
- **Primera detección:** 2026-12-26 (educ-ate H6)
- **Ocurrencias:** 1
- **Última vez:** 2026-12-26

### Vercel Blob: store privado rechaza todos los uploads (400)

- **Síntoma:** Todo upload falla con `400 Cannot use public access on a private store` (solo se ve con un token/store real; sin token los tests skipean).
- **Causa raíz:** La API v12 asume `public` cuando no se envía `x-vercel-blob-access` y el cliente no puede saber el modo del store (no hay env var ni endpoint).
- **Fix:** Header `x-vercel-blob-access` con memo `public → private`: si el 400 es inequívoco (`private store`) se corrige y reintenta una vez; el modo queda recordado por proceso. Guard: bloque auto-detect en `tests/unit/blob-client.test.ts` (`jest.resetModules()` por test porque `accessMode` vive a nivel de módulo).
- **Archivos afectados:** `lib/blob/client.ts` (media, galerías, documentos).
- **Primera detección:** 2026-12-26 (educ-ate)
- **Ocurrencias:** 1
- **Última vez:** 2026-12-26

### Resend "domain is not verified" en producción → `success: true` silencioso

- **Síntoma:** Registro/verificación colgados: el usuario nunca recibe el código y nadie ve un error.
- **Causa raíz:** El manejo de `result.error` trataba el dominio sin verificar como caso de desarrollo y devolvía `{success: true}`; además no había alternativa de envío para proyectos sin dominio propio.
- **Fix:** `resolveEmailTransport()` puro (smtp → resend → log) con `nodemailer` como alternativa, y fallo **honesto** en producción (`success:false` + log). Guard: `tests/unit/email-transport.test.ts`.
- **Archivos afectados:** `lib/email/send-verification.ts`, `.env.example` (`SMTP_*`).
- **Primera detección:** 2026-12-26 (baches)
- **Ocurrencias:** 1
- **Última vez:** 2026-12-26

### Página pública sin try/catch → caída de DB = 500 en todo el sitio

- **Síntoma:** Neon caído → 500 en home, blog, shop y dinámicas (el `StaticFallback` no se activa porque la excepción se propaga).
- **Causa raíz:** `getCachedPage`/`getCachedNavigation`/`getCachedPosts`/`getCachedProducts` lanzan y los RSC no los envuelven; el fallback solo cubre el caso `null`.
- **Fix:** try/catch (o `.catch()` en `Promise.all`) con degradación por tipo de página: home → hero estático, listados → empty state, detalle → `notFound()` (404), layout → `DEFAULT_NAVIGATION`. Guard: `tests/unit/public-db-fallback.test.tsx`.
- **Archivos afectados:** `app/(public)/{layout,page,[slug],blog/*,shop/*}.tsx`.
- **Primera detección:** 2026-12-26 (padel-evaluation)
- **Ocurrencias:** 1
- **Última vez:** 2026-12-26
