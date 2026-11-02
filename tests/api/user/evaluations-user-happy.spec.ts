/**
 * Happy-path de la vista del SUJETO (`/api/user/evaluations*` — R1b.3).
 * Cubre: 200 lista con rubricTitle (obs-1) · 200 detalle propio publicado ·
 * 404 ajena · 404 draft propia · 403 TEMPORARY · 401 sin sesión.
 * Skips ambientales: sin DATABASE_URL · sin servidor · 0012 sin apply.
 * @group api
 */
import { test, expect } from "@playwright/test";
import bcrypt from "bcryptjs";
import {
  BASE_URL,
  createAdminContext,
  createAuthedContext,
  createUser,
  deleteUserByEmail,
  getPool,
  serverUp,
} from "../admin/marketing/helpers";

const ADMIN_EMAIL = `admin-user-evals-${Date.now()}@test.local`;
const SUBJECT_EMAIL = `subject-user-evals-${Date.now()}@test.local`;
const OTHER_EMAIL = `other-user-evals-${Date.now()}@test.local`;
const TEMP_EMAIL = `temp-user-evals-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";
const SUFFIX = Date.now();

test.describe("User evaluations — happy-path (vista del sujeto)", () => {
  const HAS_DB = Boolean(process.env.DATABASE_URL);
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL (SQL real contra PG local/NeonDB)", () => {});
    return;
  }

  let tableReady = false;
  let adminCtx: Awaited<ReturnType<typeof createAdminContext>> | null = null;
  let subjectCtx: Awaited<ReturnType<typeof createAuthedContext>> | null = null;
  let tempCtx: Awaited<ReturnType<typeof createAuthedContext>> | null = null;
  let publishedId = "";
  let draftId = "";
  let otherPublishedId = "";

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
    await createUser({ role: "USER", email: OTHER_EMAIL, password: PASSWORD });
    // TEMPORARY (sin verificar) → 403 en los 2 endpoints (solo ACTIVE).
    // Hash bcrypt real para que el login de TEMPORARY sí funcione (Fase M:
    // authorize no bloquea TEMPORARY; el guard posterior exige ACTIVE).
    const tempHash = await bcrypt.hash(PASSWORD, 10);
    const temp = await pool.query(
      `INSERT INTO users (id, email, first_name, last_name, password_hash, status, role, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, 'Temp', 'User', $2, 'TEMPORARY', 'USER', now(), now())`,
      [TEMP_EMAIL, tempHash]
    );
    expect(temp.rowCount).toBe(1);

    adminCtx = await createAdminContext(ADMIN_EMAIL, PASSWORD);
    subjectCtx = await createAuthedContext(SUBJECT_EMAIL, PASSWORD);

    // Rúbrica activa + evaluación PUBLICADA del subject (flujo admin completo).
    const created = await adminCtx.post("/api/admin/rubrics", {
      data: {
        title: `User View Rubric ${SUFFIX}`,
        criteria: [
          { name: "Criterio A", descriptors: ["e", "b", "a", "d"] },
          { name: "Criterio B", descriptors: ["e", "b", "a", "d"] },
        ],
      },
    });
    expect(created.status()).toBe(201);
    const rubric = (await created.json()).rubric;
    const activate = await adminCtx.patch(`/api/admin/rubrics/${rubric.id}`, {
      data: { status: "active" },
    });
    expect(activate.status()).toBe(200);

    const { rows: subjectRows } = await pool.query(`SELECT id FROM users WHERE email = $1`, [SUBJECT_EMAIL]);
    const { rows: otherRows } = await pool.query(`SELECT id FROM users WHERE email = $1`, [OTHER_EMAIL]);
    const subjectId = subjectRows[0].id;
    const otherId = otherRows[0].id;

    // Publicada propia (v1)
    const evalRes = await adminCtx.post("/api/admin/evaluations", {
      data: { subjectId, rubricId: rubric.id },
    });
    expect(evalRes.status()).toBe(201);
    publishedId = (await evalRes.json()).evaluation.id;
    const detail = await adminCtx.get(`/api/admin/rubrics/${rubric.id}`);
    const rubricBody = await detail.json();
    const criteriaIds = rubricBody.criteria.map((c: { id: string }) => c.id);
    const levelIds = rubricBody.levels.map((l: { id: string }) => l.id);
    const scored = await adminCtx.patch(`/api/admin/evaluations/${publishedId}`, {
      data: { scores: criteriaIds.map((criteriaId: string) => ({ criteriaId, levelId: levelIds[0] })) },
    });
    expect(scored.status()).toBe(200);
    const publish = await adminCtx.post(`/api/admin/evaluations/${publishedId}/publish`);
    expect(publish.status()).toBe(200);

    // Draft propia (nunca publicada → 404 para el sujeto)
    const draftRes = await adminCtx.post("/api/admin/evaluations", {
      data: { subjectId, rubricId: rubric.id },
    });
    expect(draftRes.status()).toBe(201);
    draftId = (await draftRes.json()).evaluation.id;

    // Publicada de OTRO usuario (ajena → 404 para el subject)
    const otherRes = await adminCtx.post("/api/admin/evaluations", {
      data: { subjectId: otherId, rubricId: rubric.id },
    });
    expect(otherRes.status()).toBe(201);
    otherPublishedId = (await otherRes.json()).evaluation.id;
    const otherScored = await adminCtx.patch(`/api/admin/evaluations/${otherPublishedId}`, {
      data: { scores: criteriaIds.map((criteriaId: string) => ({ criteriaId, levelId: levelIds[0] })) },
    });
    expect(otherScored.status()).toBe(200);
    const otherPublish = await adminCtx.post(`/api/admin/evaluations/${otherPublishedId}/publish`);
    expect(otherPublish.status()).toBe(200);
  });

  test.afterAll(async () => {
    await adminCtx?.dispose();
    await subjectCtx?.dispose();
    await tempCtx?.dispose().catch(() => undefined);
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
    await deleteUserByEmail(OTHER_EMAIL).catch(() => undefined);
    await deleteUserByEmail(SUBJECT_EMAIL).catch(() => undefined);
    await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
  });

  test("200 lista: solo las propias publicadas con rubricTitle (obs-1)", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0012 sin apply — ejecutar pnpm run db:migrate");
    test.skip(!publishedId, "flujo previo incompleto");

    const res = await subjectCtx!.get("/api/user/evaluations");
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.evaluations)).toBe(true);
    expect(body.evaluations).toHaveLength(1); // la draft y la ajena no aparecen
    const item = body.evaluations[0];
    expect(item.id).toBe(publishedId);
    expect(item.rubricTitle).toBe(`User View Rubric ${SUFFIX}`); // obs-1
    expect(item.version).toBe(1);
    expect(item.totalScore).toBe(8);
    expect(item.maxScore).toBe(8);
    expect(item.publishedAt).toBeTruthy();
    // Shape exacto del contrato §7.1 (sin campos extra)
    expect(Object.keys(item).sort()).toEqual(
      ["id", "maxScore", "publishedAt", "rubricTitle", "totalScore", "version"].sort()
    );

    const badQuery = await subjectCtx!.get("/api/user/evaluations?limit=0");
    expect(badQuery.status()).toBe(400);
  });

  test("200 detalle propio publicado con scores enriquecidos", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0012 sin apply — ejecutar pnpm run db:migrate");
    test.skip(!publishedId, "flujo previo incompleto");

    const res = await subjectCtx!.get(`/api/user/evaluations/${publishedId}`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.evaluation.id).toBe(publishedId);
    expect(body.evaluation.status).toBe("published");
    expect(body.scores).toHaveLength(2);
    expect(body.scores[0].criterionName).toBeTruthy();
    expect(body.scores[0].levelName).toBeTruthy();
  });

  test("404 ajena, 404 draft propia y 404 id malformado (anti-IDOR)", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0012 sin apply — ejecutar pnpm run db:migrate");
    test.skip(!publishedId || !draftId || !otherPublishedId, "flujo previo incompleto");

    const foreign = await subjectCtx!.get(`/api/user/evaluations/${otherPublishedId}`);
    expect(foreign.status()).toBe(404);

    const draft = await subjectCtx!.get(`/api/user/evaluations/${draftId}`);
    expect(draft.status()).toBe(404);

    const malformed = await subjectCtx!.get("/api/user/evaluations/no-es-uuid");
    expect(malformed.status()).toBe(404);

    const unknown = await subjectCtx!.get("/api/user/evaluations/00000000-0000-0000-0000-000000000000");
    expect(unknown.status()).toBe(404);
  });

  test("403 TEMPORARY en los 2 endpoints (solo ACTIVE)", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0012 sin apply — ejecutar pnpm run db:migrate");
    test.skip(!publishedId, "flujo previo incompleto");

    tempCtx = await createAuthedContext(TEMP_EMAIL, PASSWORD).catch(() => null);
    test.skip(!tempCtx, "login TEMPORARY no disponible (authorize falló)");

    const list = await tempCtx!.get("/api/user/evaluations");
    expect(list.status()).toBe(403);

    const detail = await tempCtx!.get(`/api/user/evaluations/${publishedId}`);
    expect(detail.status()).toBe(403);
  });

  test("401 sin sesión en los 2 endpoints", async ({ request }) => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);

    const list = await request.fetch(`${BASE_URL}/api/user/evaluations`);
    expect(list.status()).toBe(401);

    const detail = await request.fetch(`${BASE_URL}/api/user/evaluations/00000000-0000-0000-0000-000000000000`);
    expect(detail.status()).toBe(401);
  });
});
