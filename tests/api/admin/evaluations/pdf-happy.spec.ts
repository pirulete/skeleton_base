/**
 * Happy-path del export PDF (R2 — technical-design §7.2/§8):
 * 200 `application/pdf` con body `%PDF` + headers (attachment, no-store) ·
 * 400 sobre draft (AC7) · 404 id desconocido/malformado. Los guards 401/403
 * de la op viven en `evaluations-guard.spec.ts` (paradigma guard/happy).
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

const ADMIN_EMAIL = `admin-pdf-${Date.now()}@test.local`;
const SUBJECT_EMAIL = `subject-pdf-${Date.now()}@test.local`;
const PASSWORD = "TestPass123!";
const SUFFIX = Date.now();

test.describe("Admin evaluations PDF — happy-path", () => {
  const HAS_DB = Boolean(process.env.DATABASE_URL);
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL (SQL real contra PG local/NeonDB)", () => {});
    return;
  }

  let tableReady = false;
  let ctx: Awaited<ReturnType<typeof createAdminContext>> | null = null;
  let rubricId = "";
  let criteriaIds: string[] = [];
  let levelIds: string[] = [];
  let subjectId = "";
  let publishedId = "";
  let draftId = "";

  test.beforeAll(async () => {
    const { rows } = await getPool().query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'evaluations' AND column_name = 'subject_id'`
    );
    tableReady = rows.length > 0;
    if (!tableReady) return;

    await createUser({ role: "ADMIN", email: ADMIN_EMAIL, password: PASSWORD });
    await createUser({ role: "USER", email: SUBJECT_EMAIL, password: PASSWORD });

    ctx = await createAdminContext(ADMIN_EMAIL, PASSWORD);

    const { rows: subjectRows } = await getPool().query(`SELECT id FROM users WHERE email = $1`, [SUBJECT_EMAIL]);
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
        .query(`DELETE FROM rubrics WHERE owner_id = (SELECT id FROM users WHERE email = $1)`, [ADMIN_EMAIL])
        .catch(() => undefined);
    }
    await deleteUserByEmail(SUBJECT_EMAIL).catch(() => undefined);
    await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
  });

  test("publicada → 200 %PDF + headers; draft → 400; 404; 400 id malformado", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0012 sin apply (tabla evaluations ausente) — ejecutar pnpm run db:migrate");

    // Rúbrica activa con 1 criterio
    const created = await ctx!.post("/api/admin/rubrics", {
      data: { title: `PDF Rubric ${SUFFIX}`, criteria: [{ name: "Participación", descriptors: ["e", "b", "a", "d"] }] },
    });
    expect(created.status()).toBe(201);
    rubricId = (await created.json()).rubric.id;
    expect((await ctx!.patch(`/api/admin/rubrics/${rubricId}`, { data: { status: "active" } })).status()).toBe(200);

    const detail = await ctx!.get(`/api/admin/rubrics/${rubricId}`);
    const detailBody = await detail.json();
    criteriaIds = detailBody.criteria.map((c: { id: string }) => c.id);
    levelIds = detailBody.levels.map((l: { id: string }) => l.id);

    // Evaluación → scores → publicar
    const evalRes = await ctx!.post("/api/admin/evaluations", { data: { subjectId, rubricId } });
    expect(evalRes.status()).toBe(201);
    publishedId = (await evalRes.json()).evaluation.id;
    const scores = await ctx!.patch(`/api/admin/evaluations/${publishedId}`, {
      data: { scores: [{ criteriaId: criteriaIds[0], levelId: levelIds[0], comment: "Bien" }] },
    });
    expect(scores.status()).toBe(200);
    expect((await ctx!.post(`/api/admin/evaluations/${publishedId}/publish`)).status()).toBe(200);

    // 200: PDF real
    const pdf = await ctx!.get(`/api/admin/evaluations/${publishedId}/pdf`);
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()["content-type"]).toContain("application/pdf");
    expect(pdf.headers()["content-disposition"]).toContain(`evaluacion-${publishedId}.pdf`);
    expect(pdf.headers()["cache-control"]).toBe("no-store");
    const body = await pdf.body();
    expect(body.subarray(0, 4).toString("utf8")).toBe("%PDF");

    // 400: draft no exportable (AC7)
    const draftRes = await ctx!.post("/api/admin/evaluations", { data: { subjectId, rubricId } });
    expect(draftRes.status()).toBe(201);
    draftId = (await draftRes.json()).evaluation.id;
    const draftPdf = await ctx!.get(`/api/admin/evaluations/${draftId}/pdf`);
    expect(draftPdf.status()).toBe(400);
    expect((await draftPdf.json()).code).toBe("NOT_PUBLISHED");

    // 404: id desconocido / malformado
    const missing = await ctx!.get("/api/admin/evaluations/00000000-0000-0000-0000-000000000000/pdf");
    expect(missing.status()).toBe(404);
    const malformed = await ctx!.get("/api/admin/evaluations/nope/pdf");
    expect(malformed.status()).toBe(400);
  });
});
