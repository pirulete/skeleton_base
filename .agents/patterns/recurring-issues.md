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
