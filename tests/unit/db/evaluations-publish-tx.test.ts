/**
 * Unit — publish versionada con SQL REAL contra PG local (obs-2 del
 * design-review: los tests R1a mockeaban la db; el índice único parcial y la
 * carrera de publish nunca se ejercitaban contra Postgres).
 *
 * Qué valida (AC1, technical-design §4.5 + ND-13 + ND-4):
 *  - versionado 1..N por (subject, rubric) con COALESCE(MAX,0)+1;
 *  - doble submit del mismo draft → not_draft (UPDATE condicionado a draft);
 *  - scores incompletos → incomplete + missingCriteria (hard-block);
 *  - índice único parcial `evaluations_subject_rubric_version_idx` → 23505 real;
 *  - carrera de publish entre 2 drafts distintos → 23505 real → version_conflict;
 *  - updateRubric con `criteria` sobre rúbrica con evaluaciones → rubric_locked.
 *
 * Cómo correrlo (requiere 0012 aplicada en el PG local):
 *
 *   DATABASE_URL="postgresql://qa:qa@localhost:5433/skeleton" \
 *     npx jest tests/unit/db/evaluations-publish-tx.test.ts --coverage=false
 *
 * Sin DATABASE_URL la suite se skipea (skip ambiental, patrón
 * `tenant-isolation.test.ts`). Con una URL sin 0012 el preflight falla con
 * instrucción accionable (el migrador puede reportar éxito sin ejecutar SQL).
 * Limpieza hermética: evaluations → rubric (cascade) → users por marker.
 * @jest-environment node
 */
import { Pool, Client } from "pg";
import { db } from "@/lib/db";
import { createRubric, getRubricById, updateRubric } from "@/lib/db/queries/rubric";
import {
  createEvaluation,
  updateEvaluationScores,
  publishEvaluation,
} from "@/lib/db/queries/evaluations";

// FL5 (port desde educ-ate): sin timeout propio — la política vive en
// jest.config.testTimeout (120_000). El jest.setTimeout(60_000) pisaba el
// global y esta suite SQL real caía en la corrida completa.
const HAS_DB = Boolean(process.env.DATABASE_URL);
const describeIfDb = HAS_DB ? describe : describe.skip;

const RUN = Date.now();
const ADMIN_EMAIL = `pub-tx-admin-${RUN}@test.local`;
const SUBJECT_EMAIL = `pub-tx-subject-${RUN}@test.local`;

let pool: Pool;
let adminId: string;
let subjectId: string;
let rubricId: string;
let criteriaIds: string[];
let levelIds: string[];

/** Scores completos para un draft: un entry por criterio (nivel Excelente). */
async function scoreAll(evaluationId: string) {
  const updated = await updateEvaluationScores(evaluationId, {
    scores: criteriaIds.map((criteriaId) => ({ criteriaId, levelId: levelIds[0] })),
  });
  expect(updated).not.toBeNull();
}

/** Crea un draft con scores completos listo para publicar. */
async function createScoredDraft(): Promise<string> {
  const evaluation = await createEvaluation({ subjectId, rubricId, evaluatorId: adminId });
  await scoreAll(evaluation.id);
  return evaluation.id;
}

/** Espera (≤5s) a que el UPDATE de publish quede bloqueado en el lock del row. */
async function waitForPublishUpdateLock(): Promise<void> {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const { rows } = await pool.query(
      `SELECT count(*)::int AS n FROM pg_stat_activity
       WHERE datname = current_database() AND wait_event_type = 'Lock'
         AND query ILIKE '%update%evaluations%'`
    );
    if (rows[0].n > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("publishEvaluation no llegó a bloquear su UPDATE en 5s (lock inesperado)");
}

describeIfDb("publish versionada con SQL real (obs-2 · AC1)", () => {
  beforeAll(async () => {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_URL?.includes("neon.tech") ? { rejectUnauthorized: false } : false,
    });

    // Preflight 0012 (AGENTS.md: verificar objetos tras db:migrate).
    const pre = await pool.query(`SELECT to_regclass('public.rubrics') AS r, to_regclass('public.evaluations') AS e`);
    if (!pre.rows[0]?.r || !pre.rows[0]?.e) {
      throw new Error(
        "migración 0012 sin aplicar en esta DB: corre " +
          '`DATABASE_URL="postgresql://qa:qa@localhost:5433/skeleton" pnpm run db:migrate && pnpm run db:verify` ' +
          "antes de este test (en Neon 0012 queda pendiente por convención)"
      );
    }

    const users = await pool.query(
      `INSERT INTO users (id, email, first_name, last_name, password_hash, status, role, email_verified_at, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, 'Pub', 'Admin', 'x', 'ACTIVE', 'ADMIN', now(), now(), now()),
              (gen_random_uuid(), $2, 'Pub', 'Subject', 'x', 'ACTIVE', 'USER', now(), now(), now())
       RETURNING id, email`,
      [ADMIN_EMAIL, SUBJECT_EMAIL]
    );
    adminId = users.rows.find((r) => r.email === ADMIN_EMAIL).id;
    subjectId = users.rows.find((r) => r.email === SUBJECT_EMAIL).id;

    const rubric = await createRubric({
      ownerId: adminId,
      title: `Pub TX ${RUN}`,
      criteria: [
        { name: "Criterio 1", descriptors: ["d1", "d2", "d3", "d4"] },
        { name: "Criterio 2", descriptors: ["d1", "d2", "d3", "d4"] },
      ],
    });
    rubricId = rubric.id;

    const detail = await getRubricById(rubricId);
    expect(detail).not.toBeNull();
    criteriaIds = detail!.criteria.map((c) => c.id);
    levelIds = detail!.levels.map((l) => l.id);
    expect(criteriaIds).toHaveLength(2);
    expect(levelIds).toHaveLength(4);
  });

  afterAll(async () => {
    // Orden anti-FK: evaluations → rubric (cascade) → users.
    if (rubricId) {
      await pool.query(`DELETE FROM evaluations WHERE rubric_id = $1`, [rubricId]).catch(() => undefined);
      await pool.query(`DELETE FROM rubrics WHERE id = $1`, [rubricId]).catch(() => undefined);
    }
    await pool
      .query(`DELETE FROM users WHERE email IN ($1, $2)`, [ADMIN_EMAIL, SUBJECT_EMAIL])
      .catch(() => undefined);
    await pool.end().catch(() => undefined);
    // Cierra el pool real de la app (drizzle $client): sin esto Jest queda con handle abierto.
    await (db as unknown as { $client: Pool }).$client.end().catch(() => undefined);
  });

  it("v1 → v2 con SQL real + warning ALREADY_PUBLISHED en la 2ª", async () => {
    const evalA = await createScoredDraft();
    const first = await publishEvaluation(adminId, evalA);
    expect(first).toMatchObject({ ok: true, warnings: [] });
    if (!first.ok) throw new Error("unreachable");
    expect(first.evaluation.version).toBe(1);
    expect(first.evaluation.maxScore).toBe(8); // 2 criterios × 4 (denormalizado)

    const evalB = await createScoredDraft();
    const second = await publishEvaluation(adminId, evalB);
    expect(second).toMatchObject({ ok: true, warnings: ["ALREADY_PUBLISHED"] });
    if (!second.ok) throw new Error("unreachable");
    expect(second.evaluation.version).toBe(2);

    // Verificación directa en la DB (no solo en la respuesta).
    const { rows } = await pool.query(
      `SELECT id, version, status, max_score FROM evaluations
       WHERE id IN ($1, $2) ORDER BY version`,
      [evalA, evalB]
    );
    expect(rows.map((r) => [r.version, r.status, r.max_score])).toEqual([
      [1, "published", 8],
      [2, "published", 8],
    ]);
  });

  it("doble submit del mismo draft → not_draft (ND-13: UPDATE condicionado)", async () => {
    const evalC = await createScoredDraft();
    expect((await publishEvaluation(adminId, evalC)).ok).toBe(true);

    expect(await publishEvaluation(adminId, evalC)).toEqual({ ok: false, reason: "not_draft" });

    // Y la fila no se re-versionó (sigue en v3 del primer publish).
    const { rows } = await pool.query(`SELECT version FROM evaluations WHERE id = $1`, [evalC]);
    expect(rows[0].version).toBe(3);
  });

  it("scores incompletos → incomplete + missingCriteria (sin publicar)", async () => {
    const evalD = await createEvaluation({ subjectId, rubricId, evaluatorId: adminId });
    // Solo 1 de los 2 criterios.
    await updateEvaluationScores(evalD.id, {
      scores: [{ criteriaId: criteriaIds[0], levelId: levelIds[0] }],
    });

    expect(await publishEvaluation(adminId, evalD.id)).toEqual({
      ok: false,
      reason: "incomplete",
      missingCriteria: 1,
    });

    const { rows } = await pool.query(`SELECT status FROM evaluations WHERE id = $1`, [evalD.id]);
    expect(rows[0].status).toBe("draft");
  });

  it("índice único parcial: INSERT de publicada con versión duplicada → 23505 real", async () => {
    // La versión 1 ya la usa evalA (subject, rubric) — el índice WHERE published
    // debe rechazarlo en la DB real (el unit mockeado jamás lo ejercitaba).
    await expect(
      pool.query(
        `INSERT INTO evaluations (id, subject_id, evaluator_id, rubric_id, status, version, total_score, max_score, published_at, created_at, updated_at)
         VALUES (gen_random_uuid(), $1, $2, $3, 'published', 1, 8, 8, now(), now(), now())`,
        [subjectId, adminId, rubricId]
      )
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("carrera de publish entre 2 drafts: 23505 real → version_conflict (obs-2)", async () => {
    const evalE = await createScoredDraft();
    const evalF = await createScoredDraft();

    // Lock del row de E desde una conexión dedicada: E queda bloqueado en su
    // UPDATE DESPUÉS de calcular version=4 (MAX=3) y ANTES de commitear.
    const lockClient = new Client({ connectionString: process.env.DATABASE_URL });
    await lockClient.connect();
    await lockClient.query("BEGIN");
    await lockClient.query(`UPDATE evaluations SET updated_at = now() WHERE id = $1`, [evalE]);

    const pendingE = publishEvaluation(adminId, evalE);
    try {
      await waitForPublishUpdateLock();

      // F corre entera: MAX sigue viendo v1..v3 (E sin commit) → también 4.
      const resultF = await publishEvaluation(adminId, evalF);
      expect(resultF).toMatchObject({ ok: true });
      if (!resultF.ok) throw new Error("unreachable");
      expect(resultF.evaluation.version).toBe(4);
    } finally {
      await lockClient.query("COMMIT");
      await lockClient.end();
    }

    // E reanuda con version=4 ya ocupada por F → 23505 → version_conflict.
    expect(await pendingE).toEqual({ ok: false, reason: "version_conflict" });

    const { rows } = await pool.query(
      `SELECT id, version FROM evaluations WHERE id IN ($1, $2)`,
      [evalE, evalF]
    );
    const byId = new Map(rows.map((r) => [r.id, r.version]));
    expect(byId.get(evalF)).toBe(4);
    expect(byId.get(evalE)).toBeNull(); // rollback total de la carrera
  });

  it("RUBRIC_LOCKED al editar criteria con evaluaciones (ND-4); title/status siguen editables", async () => {
    const locked = await updateRubric(rubricId, {
      criteria: [{ name: "Matriz nueva", descriptors: ["a", "b", "c", "d"] }],
    });
    expect(locked).toEqual({ ok: false, reason: "rubric_locked" });

    // La matriz no se tocó.
    const detail = await getRubricById(rubricId);
    expect(detail!.criteria.map((c) => c.name)).toEqual(["Criterio 1", "Criterio 2"]);

    const titleUpdate = await updateRubric(rubricId, { title: `Pub TX ${RUN} (editada)` });
    expect(titleUpdate).toMatchObject({ ok: true });

    const statusUpdate = await updateRubric(rubricId, { status: "archived" });
    expect(statusUpdate).toMatchObject({ ok: true });
  });
});
