/**
 * Happy-path de Rúbricas admin (SQL real contra PG local / NeonDB).
 * Cubre: 400 descriptors ≠ 4 → 201 + SELECT 4 niveles/criterios/descriptors,
 * GET detalle, PATCH título/status (activar → archivar), 409 RUBRIC_LOCKED
 * (matriz con evaluaciones, ND-4), list con counts y 400 en query inválida.
 * Skips ambientales documentados (convención Fase B):
 *  - sin DATABASE_URL → todo el archivo (SQL real);
 *  - servidor no disponible en BASE_URL;
 *  - migración 0012 sin apply (tabla rubrics ausente en information_schema).
 * @group api
 */
import { test, expect } from "@playwright/test";
import {
  BASE_URL,
  createAdminContext,
  createUser,
  deleteUserByEmail,
  getPool,
  serverUp,
} from "../marketing/helpers";

const ADMIN_EMAIL = `admin-rubrics-${Date.now()}@test.local`;
const ADMIN_PASSWORD = "TestPass123!";
const SUFFIX = Date.now();

type Json = Record<string, any>;

test.describe("Admin rubrics — happy-path", () => {
  const HAS_DB = Boolean(process.env.DATABASE_URL);
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL (SQL real contra PG local/NeonDB)", () => {});
    return;
  }

  let tableReady = false;
  let ctx: Awaited<ReturnType<typeof createAdminContext>> | null = null;
  let rubricId = "";

  test.beforeAll(async () => {
    // Verificación de columna post-migración (regla AGENTS.md): el migrador
    // puede reportar éxito sin ejecutar el SQL → skip explícito si falta.
    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'rubrics' AND column_name = 'owner_id'`
    );
    tableReady = rows.length > 0;
    if (!tableReady) return;

    await createUser({ role: "ADMIN", email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    ctx = await createAdminContext(ADMIN_EMAIL, ADMIN_PASSWORD);
  });

  test.afterAll(async () => {
    await ctx?.dispose();
    if (tableReady) {
      // Limpieza hermética por owner (sobrevive retries: borra lo que sea que
      // haya creado este admin, incluyendo drafts de evaluaciones sueltos).
      const pool = getPool();
      await pool
        .query(
          `DELETE FROM evaluations WHERE rubric_id IN (
             SELECT id FROM rubrics WHERE owner_id = (SELECT id FROM users WHERE email = $1)
           )`,
          [ADMIN_EMAIL]
        )
        .catch(() => undefined);
      await pool
        .query(`DELETE FROM rubrics WHERE owner_id = (SELECT id FROM users WHERE email = $1)`, [
          ADMIN_EMAIL,
        ])
        .catch(() => undefined);
    }
    await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
  });

  test("400 descriptors ≠ 4 → 201 + 4 niveles/criterios/descriptors en DB", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0012 sin apply (tabla rubrics ausente) — ejecutar pnpm run db:migrate");

    // 400: descriptors ≠ 4 (contrato §7.1)
    const bad = await ctx!.post("/api/admin/rubrics", {
      data: {
        title: `Inválida ${SUFFIX}`,
        criteria: [{ name: "C1", descriptors: ["a", "b", "c"] }],
      },
    });
    expect(bad.status()).toBe(400);

    // 400: 0 criterios
    const empty = await ctx!.post("/api/admin/rubrics", {
      data: { title: `Vacía ${SUFFIX}`, criteria: [] },
    });
    expect(empty.status()).toBe(400);

    // 201
    const res = await ctx!.post("/api/admin/rubrics", {
      data: {
        title: `Rubric Happy ${SUFFIX}`,
        criteria: [
          { name: "Participación", descriptors: ["excelente", "bueno", "aceptable", "desarrollo"] },
          { name: "Técnica", descriptors: ["e1", "b1", "a1", "d1"] },
        ],
      },
    });
    expect(res.status()).toBe(201);
    const { rubric } = await res.json();
    expect(rubric.title).toBe(`Rubric Happy ${SUFFIX}`);
    expect(rubric.status).toBe("draft");
    rubricId = rubric.id;

    // SELECT real: 4 niveles fijos + 2 criterios + 8 descriptors (2 × 4).
    const pool = getPool();
    const levels = await pool.query(`SELECT name, score FROM rubric_levels WHERE rubric_id = $1 ORDER BY sort_order`, [rubricId]);
    expect(levels.rows.map((r) => [r.name, r.score])).toEqual([
      ["Excelente", 4],
      ["Bueno", 3],
      ["Aceptable", 2],
      ["En desarrollo", 1],
    ]);
    const criteria = await pool.query(`SELECT count(*)::int AS n FROM rubric_criteria WHERE rubric_id = $1`, [rubricId]);
    expect(criteria.rows[0].n).toBe(2);
    const descriptors = await pool.query(
      `SELECT count(*)::int AS n FROM rubric_descriptors d
       JOIN rubric_criteria c ON c.id = d.criteria_id WHERE c.rubric_id = $1`,
      [rubricId]
    );
    expect(descriptors.rows[0].n).toBe(8);
  });

  test("GET detalle 200 + PATCH título/status (activar → archivar) + 400/404", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0012 sin apply — ejecutar pnpm run db:migrate");
    test.skip(!rubricId, "rúbrica previa no creada");

    const detail = await ctx!.get(`/api/admin/rubrics/${rubricId}`);
    expect(detail.status()).toBe(200);
    const body = await detail.json();
    expect(body.rubric.id).toBe(rubricId);
    expect(body.levels).toHaveLength(4);
    expect(body.criteria).toHaveLength(2);
    expect(body.descriptors).toHaveLength(8);

    // PATCH título → 200 + persistencia real
    const patch = await ctx!.patch(`/api/admin/rubrics/${rubricId}`, {
      data: { title: `Rubric Happy ${SUFFIX} v2` },
    });
    expect(patch.status()).toBe(200);
    expect((await patch.json()).rubric.title).toBe(`Rubric Happy ${SUFFIX} v2`);

    // status: draft → active → archived (ND-15)
    const activate = await ctx!.patch(`/api/admin/rubrics/${rubricId}`, { data: { status: "active" } });
    expect(activate.status()).toBe(200);
    expect((await activate.json()).rubric.status).toBe("active");
    const archive = await ctx!.patch(`/api/admin/rubrics/${rubricId}`, { data: { status: "archived" } });
    expect(archive.status()).toBe(200);
    expect((await archive.json()).rubric.status).toBe("archived");

    // 400: PATCH sin campos · 400 uuid malformado · 404 id desconocido
    const emptyPatch = await ctx!.patch(`/api/admin/rubrics/${rubricId}`, { data: {} });
    expect(emptyPatch.status()).toBe(400);
    const malformed = await ctx!.get(`/api/admin/rubrics/no-es-uuid`);
    expect(malformed.status()).toBe(400);
    const missing = await ctx!.get(`/api/admin/rubrics/00000000-0000-0000-0000-000000000000`);
    expect(missing.status()).toBe(404);
  });

  test("409 RUBRIC_LOCKED al editar la matriz con evaluaciones (ND-4)", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0012 sin apply — ejecutar pnpm run db:migrate");
    test.skip(!rubricId, "rúbrica previa no creada");

    const pool = getPool();
    const { rows: adminRows } = await pool.query(`SELECT id FROM users WHERE email = $1`, [ADMIN_EMAIL]);
    // Evaluación draft insertada directo (el handler solo cuenta, no valida status).
    await pool.query(
      `INSERT INTO evaluations (id, subject_id, evaluator_id, rubric_id, status, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, $1, $2, 'draft', now(), now())`,
      [adminRows[0].id, rubricId]
    );

    const locked = await ctx!.patch(`/api/admin/rubrics/${rubricId}`, {
      data: {
        criteria: [{ name: "Matriz nueva", descriptors: ["a", "b", "c", "d"] }],
      },
    });
    expect(locked.status()).toBe(409);
    expect((await locked.json()).code).toBe("RUBRIC_LOCKED");

    // La matriz original quedó intacta (sin delete+reinsert).
    const criteria = await pool.query(
      `SELECT name FROM rubric_criteria WHERE rubric_id = $1 ORDER BY sort_order`,
      [rubricId]
    );
    expect(criteria.rows.map((r) => r.name)).toEqual(["Participación", "Técnica"]);
  });

  test("GET list con counts + filtros; 400 en query inválida", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0012 sin apply — ejecutar pnpm run db:migrate");
    test.skip(!rubricId, "rúbrica previa no creada");

    const list = await ctx!.get(`/api/admin/rubrics?limit=100&status=archived`);
    expect(list.status()).toBe(200);
    const body = await list.json();
    expect(typeof body.total).toBe("number");
    const found = (body.rubrics as Json[]).find((r) => r.id === rubricId);
    expect(found).toBeTruthy();
    expect(found!.criteriaCount).toBe(2);
    expect(found!.levelCount).toBe(4);

    const bad = await ctx!.get("/api/admin/rubrics?status=nope");
    expect(bad.status()).toBe(400);
    const badLimit = await ctx!.get("/api/admin/rubrics?limit=999");
    expect(badLimit.status()).toBe(400);
  });
});
