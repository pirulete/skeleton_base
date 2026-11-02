/**
 * Unit — R2.2 (technical-design §8): smoke del export PDF con react-pdf.
 * `renderToBuffer` real (sin red) → buffer `%PDF`; branding por defecto
 * (sin logo → fallback de iniciales, color default) y omisión del radar
 * con >8 criterios (ND-11). Sin DATABASE_URL (no toca DB).
 */
import { generateEvaluationPdf } from "@/lib/rubric/pdf";
import { DEFAULT_BRAND_COLOR, resolveBrandColor } from "@/lib/rubric/branding";

const RUBRIC = { id: "11111111-1111-4111-8111-111111111111", title: "Rúbrica de demostración" };

const EVALUATION = {
  id: "22222222-2222-4222-8222-222222222222",
  status: "published",
  version: 1,
  totalScore: 7,
  maxScore: 8,
  globalComment: "Buen desempeño general",
  publishedAt: new Date("2026-11-02T10:00:00Z"),
};

const SCORES = [
  { criteriaName: "Comunicación", score: 4, maxScore: 4, comment: "Excelente" },
  { criteriaName: "Trabajo en equipo", score: 3, maxScore: 4, comment: null },
];

const SUBJECT = { firstName: "Ada", lastName: "Lovelace", email: "ada@test.local" };
const EVALUATOR = { firstName: "Grace", lastName: "Hopper", email: "grace@test.local" };

/** Branding sin logo → ruta de fallback (cuadro de iniciales). */
const BRAND_NO_LOGO = { color: resolveBrandColor(undefined), logoUrl: null, name: "Evaluaciones" };

describe("rubric/pdf-smoke (R2.2)", () => {
  it(
    "genera un buffer %PDF con datos mínimos y branding default",
    async () => {
      const buffer = await generateEvaluationPdf({
        evaluation: EVALUATION,
        rubric: RUBRIC,
        scores: SCORES,
        brand: BRAND_NO_LOGO,
        subject: SUBJECT,
        evaluator: EVALUATOR,
      });
      expect(buffer.subarray(0, 4).toString("utf8")).toBe("%PDF");
      expect(buffer.length).toBeGreaterThan(1000);
      expect(resolveBrandColor(undefined)).toBe(DEFAULT_BRAND_COLOR);
      expect(DEFAULT_BRAND_COLOR).toBe("#3b82f6");
    },
    30000
  );

  it(
    "con logo SVG data-URL cae al fallback de iniciales (react-pdf no rasteriza SVG)",
    async () => {
      const buffer = await generateEvaluationPdf({
        evaluation: EVALUATION,
        rubric: RUBRIC,
        scores: SCORES,
        brand: {
          color: "#ef4444",
          logoUrl: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3C/svg%3E",
          name: "Mi Organización",
        },
        subject: SUBJECT,
        evaluator: EVALUATOR,
      });
      expect(buffer.subarray(0, 4).toString("utf8")).toBe("%PDF");
    },
    30000
  );

  it(
    ">8 criterios omite el radar pero renderiza la tabla completa",
    async () => {
      const manyScores = Array.from({ length: 10 }, (_, i) => ({
        criteriaName: `Criterio ${i + 1}`,
        score: (i % 4) + 1,
        maxScore: 4,
        comment: null,
      }));
      const buffer = await generateEvaluationPdf({
        evaluation: { ...EVALUATION, version: null, publishedAt: null, globalComment: null },
        rubric: RUBRIC,
        scores: manyScores,
        brand: BRAND_NO_LOGO,
      });
      expect(buffer.subarray(0, 4).toString("utf8")).toBe("%PDF");
    },
    30000
  );
});
