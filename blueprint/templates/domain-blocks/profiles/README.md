# Domain block template — `profiles` (Profile Grid)

Ejemplo completo de **domain block** inyectable por el blueprint. Un domain block
es un server component que lee una tabla de dominio propia con caché tags
(patrón `lib/marketing/cache.ts`) y se comporta como un block más del CMS
(selector, form y tolerancia incluidos).

Se inyecta con:

```bash
node scripts/init-project.mjs --name mi-app --domain-block profiles
# o sobre un clon existente:
node scripts/init-project.mjs --name mi-app --domain-block profiles --target ../mi-app
```

## Qué inyecta

| Pieza | Archivo en tu proyecto |
|---|---|
| Tabla `domain_profiles` + valor `'profile_grid'` en el enum | `lib/db/schema.ts` (ops de `anchors.json`) |
| Schema Zod `profileGridSchema` + entrada en `BLOCK_TYPE_REGISTRY` | `lib/marketing/schemas/blocks.ts` |
| Preview client en `BLOCKS` (admin) | `components/marketing/blocks/profile-grid-preview.tsx` |
| Dispatcher server `SectionBlock` + `DOMAIN_BLOCKS` | `components/marketing/section-block.tsx` (ya existe en el skeleton con `gallery`; el op `domain-blocks-registry` inyecta la entrada `profile_grid` — **sin copy**: 13 replace ops + 1 append, 8 copies) |
| Block server `ProfileGridBlock` | `components/marketing/blocks/profile-grid.tsx` |
| Query + caché (`domain:profiles`, `safe()` → `[]`) | `lib/marketing/domain-cache.ts` |
| Form en el selector del admin | `components/admin/marketing/section-type-forms/profile-grid-form.tsx` |
| Seed idempotente (count-guard, nunca aborta) | `scripts/seed-domain-profiles.ts` |
| Tests (unit + API happy + E2E) | `tests/unit/domain-blocks-profiles.test.ts`, `tests/api/admin/marketing/profile-grid-happy.spec.ts`, `tests/e2e/profile-grid-block.spec.ts` |

Sin endpoint nuevo: el block lee la DB directo desde el server component.
Si agregás un endpoint propio, documentalo en `lib/api-docs/spec.ts`.

## Renombra esto a tu dominio

Checklist de find/replace sobre tu proyecto (la fuente de verdad de los textos
es `anchors.json`; los nombres a renombrar):

1. `domain_profiles` → tu tabla (schema.ts + domain-cache.ts + block + seed + tests).
2. `profile_grid` → tu block type (schema.ts enum, blocks.ts, section-block.tsx,
   form index, api-docs schemas/marketing.ts, tests). Mantené el valor **al final**
   del array del enum para que drizzle-kit emita solo `ADD VALUE`.
3. `ProfileGrid*` → tus componentes (`ProfileGridBlock`, `ProfileGridPreview`, `ProfileGridForm`).
4. `domain:profiles` → tu cache tag (`DOMAIN_CACHE_TAGS`).
5. Rutas de `copies` en `anchors.json` si renombrás los archivos.
6. Regenerá la migración en tu proyecto: `pnpm run db:generate` + `pnpm run db:migrate`.

## Cómo agregar un 2º domain block

1. Copiá esta carpeta como referencia (`anchors.json` + snippets + tests).
2. Definí tu tabla + valor de enum al final del array + tu schema Zod en el registry.
3. Creá tu block server + query con caché tag propio + `safe()` → `[]`.
4. Registralo: 1 entrada en `DOMAIN_BLOCKS` (`components/marketing/section-block.tsx`)
   + 1 entrada preview client en `BLOCKS` + 1 form en `section-type-forms/index.tsx`.
5. Extendé `anchors.json` con tus ops y agregá un drift guard equivalente.

## Notas

- `anchors.json` es la fuente única: **13 ops replace/replaceAll + 1 append +
  8 copies** (las 4 ops de páginas se eliminaron en la Fase H — las páginas ya
  usan `SectionBlock` — y el copy de `section-block.tsx` se reemplazó por el op
  `domain-blocks-registry`, que inyecta import + entrada en `DOMAIN_BLOCKS`).
- `.validation/injected` se marca en el clon tras inyectar: el drift guard del
  skeleton (`tests/unit/blueprint-domain-blocks.test.ts`) se salta las
  aserciones de "baseline limpio" ahí.
- La tolerancia del renderer no se toca: un blockType desconocido sigue
  renderizando `null` en público y error box en admin.
