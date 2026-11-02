/**
 * Happy-path de Evaluaciones admin (SQL real contra PG local / NeonDB).
 * Flujo completo (technical-design §8): rúbrica draft → 409 RUBRIC_NOT_ACTIVE
 * → activar → 404/409 SUBJECT_NOT_ACTIVE → 201 draft → scores parciales
 * (obs-3: criteriaId/levelId ajenos → 400) → publish 409 INCOMPLETE+missing
 * → completo → v1 + warnings → doble submit 409 NOT_DRAFT → 2ª evaluación →
 * v2 → serie [v1,v2] + trend → cobertura → detalle.
 * Skips ambientales documentados: sin DATABASE_URL · sin servidor ·
 * migración 0012 sin apply (preflight information_schema).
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

const ADMIN_EMAIL = `admin-evals-${Date.now()}@test.local`;
const SUBJECT_EMAIL = `subject-evals-${Date.now()}@test.local`;
const TEMP_EMAIL = `temp-evals-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";
const SUFFIX = Date.now();

type Json = Record<string, any>;

test.describe("Admin evaluations — happy-path", () => {
  const HAS_DB = Boolean(process.env.DATABASE_URL);
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL (SQL real contra PG local/NeonDB)", () => {});
    return;
  }

  let tableReady = false;
  let ctx: Awaited<ReturnType<typeof createAdminContext>> | null = null;
  let rubricId = "";
  let criteriaIds: string[] = [];
  let levelIds: string[] = []; // orden sortOrder (4,3,2,1)
  let subjectId = "";
  let tempId = "";
  let eval1Id = "";
  let eval2Id = "";

  test.beforeAll(async () => {
    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'evaluations' AND column_name = 'subject_id'`
    );
    tableReady = rows.length > 0;
    if (!tableReady) return;

    await createUser({ role: "ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
    await createUser({ role: "USER", email: SUBJECT_EMAIL, password: PASSWORD });
    // Sujeto TEMPORARY: no es seleccionable (D6/edge → 409 SUBJECT_NOT_ACTIVE).
    const hash = "x";
    const temp = await pool.query(
      `INSERT INTO users (id, email, first_name, last_name, password_hash, status, role, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, 'Temp', 'Subject', $2, 'TEMPORARY', 'USER', now(), now())
       RETURNING id`,
      [TEMP_EMAIL, hash]
    );
    tempId = temp.rows[0].id;

    ctx = await createAdminContext(ADMIN_EMAIL, PASSWORD);

    const { rows: subjectRows } = await pool.query(`SELECT id FROM users WHERE email = $1`, [SUBJECT_EMAIL]);
    subjectId = subjectRows[0].id;
  });

  test.afterAll(async () => {
    await ctx?.dispose();
    if (tableReady) {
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
    await deleteUserByEmail(TEMP_EMAIL).catch(() => undefined);
    await deleteUserByEmail(SUBJECT_EMAIL).catch(() => undefined);
    await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
  });

  test("crear rúbrica → 409 RUBRIC_NOT_ACTIVE; activar → 404/409/201 draft", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0012 sin apply (tabla evaluations ausente) — ejecutar pnpm run db:migrate");

    // Rúbrica draft
    const created = await ctx!.post("/api/admin/rubrics", {
      data: {
        title: `Evals Rubric ${SUFFIX}`,
        criteria: [
          { name: "Participación", descriptors: ["e", "b", "a", "d"] },
          { name: "Técnica", descriptors: ["e", "b", "a", "d"] },
        ],
      },
    });
    expect(created.status()).toBe(201);
    rubricId = (await created.json()).rubric.id;

    // 409: rúbrica draft no evaluable
    const notActive = await ctx!.post("/api/admin/evaluations", {
      data: { subjectId, rubricId },
    });
    expect(notActive.status()).toBe(409);
    expect((await notActive.json()).code).toBe("RUBRIC_NOT_ACTIVE");

    // 404: rúbrica/sujeto inexistentes (el 404 de rúbrica precede al 409 draft)
    const missingRubric = await ctx!.post("/api/admin/evaluations", {
      data: { subjectId, rubricId: "00000000-0000-0000-0000-000000000000" },
    });
    expect(missingRubric.status()).toBe(404);

    // Activar rúbrica
    const activate = await ctx!.patch(`/api/admin/rubrics/${rubricId}`, { data: { status: "active" } });
    expect(activate.status()).toBe(200);

    // 404: sujeto inexistente (ya con la rúbrica activa: el lookup de subject corre)
    const missingSubject = await ctx!.post("/api/admin/evaluations", {
      data: { subjectId: "00000000-0000-0000-0000-000000000000", rubricId },
    });
    expect(missingSubject.status()).toBe(404);

    // 409: sujeto TEMPORARY
    const tempSubject = await ctx!.post("/api/admin/evaluations", {
      data: { subjectId: tempId, rubricId },
    });
    expect(tempSubject.status()).toBe(409);
    expect((await tempSubject.json()).code).toBe("SUBJECT_NOT_ACTIVE");

    // 201 draft
    const res = await ctx!.post("/api/admin/evaluations", { data: { subjectId, rubricId } });
    expect(res.status()).toBe(201);
    const { evaluation } = await res.json();
    expect(evaluation.status).toBe("draft");
    expect(evaluation.version).toBeNull();
    eval1Id = evaluation.id;

    // Detalle de la rúbrica → ids de criterios y niveles reales (para scores)
    const detail = await ctx!.get(`/api/admin/rubrics/${rubricId}`);
    expect(detail.status()).toBe(200);
    const body = await detail.json();
    criteriaIds = body.criteria.map((c: Json) => c.id);
    levelIds = body.levels.map((l: Json) => l.id);
    expect(criteriaIds).toHaveLength(2);
    expect(levelIds).toHaveLength(4);
  });

  test("PATCH scores: parcial 200 + obs-3 (ids ajenos → 400); publish incompleto 409", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0012 sin apply — ejecutar pnpm run db:migrate");
    test.skip(!eval1Id, "evaluación previa no creada");

    // obs-3: criteriaId de otra rúbrica (uuid válido pero ajeno) → 400
    const foreignCriteria = await ctx!.patch(`/api/admin/evaluations/${eval1Id}`, {
      data: {
        scores: [{ criteriaId: "00000000-0000-4000-8000-0000000000ff", levelId: levelIds[0] }],
      },
    });
    expect(foreignCriteria.status()).toBe(400);

    // obs-3: levelId ajeno a la rúbrica → 400
    const foreignLevel = await ctx!.patch(`/api/admin/evaluations/${eval1Id}`, {
      data: {
        scores: [{ criteriaId: criteriaIds[0], levelId: "00000000-0000-4000-8000-0000000000ee" }],
      },
    });
    expect(foreignLevel.status()).toBe(400);

    // Scores parciales: 1 de 2 criterios (Excelente = 4) → totalScore 4
    const partial = await ctx!.patch(`/api/admin/evaluations/${eval1Id}`, {
      data: { scores: [{ criteriaId: criteriaIds[0], levelId: levelIds[0], comment: "Bien" }] },
    });
    expect(partial.status()).toBe(200);
    expect((await partial.json()).evaluation.totalScore).toBe(4);

    // Publish incompleto → 409 INCOMPLETE + missingCriteria
    const incomplete = await ctx!.post(`/api/admin/evaluations/${eval1Id}/publish`);
    expect(incomplete.status()).toBe(409);
    const incompleteBody = await incomplete.json();
    expect(incompleteBody.code).toBe("INCOMPLETE");
    expect(incompleteBody.missingCriteria).toBe(1);
  });

  test("scores completos → publish v1 + warnings; doble submit y PATCH post-publish → 409 NOT_DRAFT", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0012 sin apply — ejecutar pnpm run db:migrate");
    test.skip(!eval1Id, "evaluación previa no creada");

    // Completa: criterio2 → En desarrollo (nivel índice 3, score 1) → total 5
    const full = await ctx!.patch(`/api/admin/evaluations/${eval1Id}`, {
      data: {
        scores: [
          { criteriaId: criteriaIds[0], levelId: levelIds[0], comment: "Bien" },
          { criteriaId: criteriaIds[1], levelId: levelIds[3] },
        ],
        globalComment: "Evaluación 1",
      },
    });
    expect(full.status()).toBe(200);
    expect((await full.json()).evaluation.totalScore).toBe(5);

    // 1ª publicación → v1, sin warnings
    const publish = await ctx!.post(`/api/admin/evaluations/${eval1Id}/publish`);
    expect(publish.status()).toBe(200);
    const published = await publish.json();
    expect(published.evaluation.version).toBe(1);
    expect(published.evaluation.maxScore).toBe(8); // 2 criterios × 4
    expect(published.warnings).toEqual([]);

    // Verificación directa en DB
    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT status, version, total_score, max_score FROM evaluations WHERE id = $1`,
      [eval1Id]
    );
    expect(rows[0]).toMatchObject({ status: "published", version: 1, total_score: 5, max_score: 8 });

    // Doble submit → 409 NOT_DRAFT (ND-13) y la versión no avanza
    const again = await ctx!.post(`/api/admin/evaluations/${eval1Id}/publish`);
    expect(again.status()).toBe(409);
    expect((await again.json()).code).toBe("NOT_DRAFT");

    // PATCH de scores sobre publicada → 409 NOT_DRAFT
    const patchPublished = await ctx!.patch(`/api/admin/evaluations/${eval1Id}`, {
      data: { scores: [{ criteriaId: criteriaIds[0], levelId: levelIds[0] }] },
    });
    expect(patchPublished.status()).toBe(409);
    expect((await patchPublished.json()).code).toBe("NOT_DRAFT");
  });

  test("2ª evaluación del mismo sujeto/rúbrica → v2 + warnings ALREADY_PUBLISHED", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0012 sin apply — ejecutar pnpm run db:migrate");
    test.skip(!rubricId || !subjectId, "flujo previo incompleto");

    const created = await ctx!.post("/api/admin/evaluations", { data: { subjectId, rubricId } });
    expect(created.status()).toBe(201);
    eval2Id = (await created.json()).evaluation.id;

    // Scores completos con total mayor (ambos Excelente → 8) para trend 'up'
    const scores = await ctx!.patch(`/api/admin/evaluations/${eval2Id}`, {
      data: {
        scores: [
          { criteriaId: criteriaIds[0], levelId: levelIds[0] },
          { criteriaId: criteriaIds[1], levelId: levelIds[0] },
        ],
      },
    });
    expect(scores.status()).toBe(200);
    expect((await scores.json()).evaluation.totalScore).toBe(8);

    const publish = await ctx!.post(`/api/admin/evaluations/${eval2Id}/publish`);
    expect(publish.status()).toBe(200);
    const body = await publish.json();
    expect(body.evaluation.version).toBe(2);
    expect(body.warnings).toEqual(["ALREADY_PUBLISHED"]);

    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT version FROM evaluations WHERE subject_id = $1 AND rubric_id = $2 AND status = 'published' ORDER BY version`,
      [subjectId, rubricId]
    );
    expect(rows.map((r) => r.version)).toEqual([1, 2]);
  });

  test("serie [v1,v2] + trend up; 400 params; 404 sujeto/rúbrica inexistentes", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0012 sin apply — ejecutar pnpm run db:migrate");
    test.skip(!subjectId || !rubricId, "flujo previo incompleto");

    const res = await ctx!.get(
      `/api/admin/evaluations/series?subjectId=${subjectId}&rubricId=${rubricId}`
    );
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.series).toHaveLength(2);
    expect(body.series.map((s: Json) => s.version)).toEqual([1, 2]);
    expect(body.series[0].scores).toHaveLength(2);
    expect(body.trend).toBe("up"); // total 5 → 8

    const noParams = await ctx!.get("/api/admin/evaluations/series");
    expect(noParams.status()).toBe(400);
    const missingSubject = await ctx!.get(
      `/api/admin/evaluations/series?subjectId=00000000-0000-0000-0000-000000000000&rubricId=${rubricId}`
    );
    expect(missingSubject.status()).toBe(404);
    const missingRubric = await ctx!.get(
      `/api/admin/evaluations/series?subjectId=${subjectId}&rubricId=00000000-0000-0000-0000-000000000000`
    );
    expect(missingRubric.status()).toBe(404);
  });

  test("cobertura: coveredRubricIds + alreadyEvaluated; 400/404", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0012 sin apply — ejecutar pnpm run db:migrate");
    test.skip(!subjectId || !rubricId, "flujo previo incompleto");

    const res = await ctx!.get(`/api/admin/evaluations/coverage?subjectId=${subjectId}`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.coveredRubricIds).toContain(rubricId);
    expect(body.percentage).toBeGreaterThanOrEqual(0);
    expect(body.percentage).toBeLessThanOrEqual(100);

    const withRubric = await ctx!.get(
      `/api/admin/evaluations/coverage?subjectId=${subjectId}&rubricId=${rubricId}`
    );
    expect(withRubric.status()).toBe(200);
    expect((await withRubric.json()).alreadyEvaluated).toBe(true);

    const noParams = await ctx!.get("/api/admin/evaluations/coverage");
    expect(noParams.status()).toBe(400);
    const missingSubject = await ctx!.get(
      "/api/admin/evaluations/coverage?subjectId=00000000-0000-0000-0000-000000000000"
    );
    expect(missingSubject.status()).toBe(404);
  });

  test("GET detalle + list con filtros (200 con scores enriquecidos)", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0012 sin apply — ejecutar pnpm run db:migrate");
    test.skip(!eval1Id, "evaluación previa no creada");

    const detail = await ctx!.get(`/api/admin/evaluations/${eval1Id}`);
    expect(detail.status()).toBe(200);
    const body = await detail.json();
    expect(body.evaluation.id).toBe(eval1Id);
    expect(body.scores).toHaveLength(2);
    expect(body.scores[0].criterionName).toBeTruthy();
    expect(body.scores[0].levelName).toBeTruthy();

    const list = await ctx!.get(
      `/api/admin/evaluations?limit=100&subjectId=${subjectId}&rubricId=${rubricId}&status=published`
    );
    expect(list.status()).toBe(200);
    const listBody = await list.json();
    expect(listBody.evaluations).toHaveLength(2);
    expect(listBody.evaluations[0].rubricTitle).toBe(`Evals Rubric ${SUFFIX}`);
    expect(listBody.evaluations[0].subjectName).toBeTruthy();

    const badQuery = await ctx!.get("/api/admin/evaluations?subjectId=nope");
    expect(badQuery.status()).toBe(400);

    const missing = await ctx!.get("/api/admin/evaluations/00000000-0000-0000-0000-000000000000");
    expect(missing.status()).toBe(404);
  });
});
