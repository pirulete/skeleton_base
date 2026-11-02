/**
 * Documento PDF de evaluación publicada con branding (Fase R2 — technical-design §6.2, D3).
 * Server-only: usa `renderToBuffer` de @react-pdf/renderer — NO importar desde
 * client components. El radar se computa en lib/rubric/radar.ts (puro); el
 * renderer solo dibuja (ND-11: ejes = criterios, sin categorías de dominio).
 * Logo: data-URL PNG/http embebido; ausente o SVG data-URL → fallback con
 * iniciales del color de marca (react-pdf no rasteriza SVG de forma fiable).
 */
import { Document, Page, Text, View, StyleSheet, Svg, Polygon, Image, renderToBuffer } from "@react-pdf/renderer";
import { computeRadarPoints, computeRadarPolygon, computeGridRing } from "./radar";

export type PdfScoreRow = {
  criteriaName: string;
  /** 0..4 (escala fija de niveles, ND-5). */
  score: number;
  maxScore: number;
  comment?: string | null;
};

export type PdfPerson = {
  firstName: string | null;
  lastName: string | null;
  email: string;
};

export type PdfEvaluation = {
  id: string;
  status: string;
  version: number | null;
  totalScore: number | null;
  maxScore: number | null;
  globalComment: string | null;
  publishedAt: Date | string | null;
};

export type PdfRubric = {
  id: string;
  title: string;
};

/** Branding de marketing_settings (§6.1) — nunca lanzan, ya resueltos. */
export type Brand = {
  color: string;
  logoUrl: string | null;
  name: string;
};

const LEVEL_MAX = 4; // escala fija: Excelente 4 / Bueno 3 / Aceptable 2 / En desarrollo 1
/** ND-11: >8 criterios → se omite la sección del radar (la tabla siempre). */
const RADAR_MAX_DIMENSIONS = 8;

const styles = StyleSheet.create({
  page: { padding: 32, fontSize: 10, fontFamily: "Helvetica", color: "#1e293b" },
  brandBar: { height: 6, marginBottom: 16, borderRadius: 3 },
  header: { flexDirection: "row", alignItems: "center", marginBottom: 12 },
  logo: { width: 48, height: 48, marginRight: 12 },
  logoFallback: {
    width: 48,
    height: 48,
    marginRight: 12,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  logoFallbackText: { color: "#ffffff", fontSize: 20, fontWeight: "bold" },
  headerText: { flex: 1 },
  orgName: { fontSize: 14, fontWeight: "bold", color: "#0f172a" },
  title: { fontSize: 18, fontWeight: "bold", marginBottom: 4, color: "#0f172a" },
  subtitle: { fontSize: 10, color: "#64748b", marginBottom: 16 },
  section: { fontSize: 12, fontWeight: "bold", marginTop: 16, marginBottom: 8, color: "#0f172a" },
  infoRow: { flexDirection: "row", marginBottom: 2 },
  infoLabel: { width: 90, color: "#64748b" },
  radarWrap: { alignItems: "center", marginVertical: 8 },
  radarLabel: { position: "absolute", fontSize: 7, color: "#475569" },
  tableRow: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: "#e2e8f0", paddingVertical: 4 },
  tableCellName: { flex: 3 },
  tableCellScore: { flex: 1, textAlign: "right" },
  tableCellComment: { flex: 4, color: "#64748b" },
  comment: { fontSize: 10, lineHeight: 1.5, marginTop: 4 },
  signature: { marginTop: 32, borderTopWidth: 0.5, borderTopColor: "#cbd5e1", paddingTop: 8 },
  signatureName: { fontWeight: "bold", fontSize: 11 },
  footer: { position: "absolute", bottom: 24, left: 32, right: 32, fontSize: 8, color: "#94a3b8", textAlign: "center" },
});

function formatDate(value: Date | string | null): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  return d.toLocaleDateString("es-ES", { day: "2-digit", month: "long", year: "numeric" });
}

function fullName(p: PdfPerson | undefined): string {
  if (!p) return "—";
  return [p.firstName, p.lastName].filter(Boolean).join(" ") || p.email;
}

/** Posiciones de las etiquetas del radar (reutiliza computeRadarPoints). */
function radarLabelPositions(
  dimensions: string[],
  cx: number,
  cy: number,
  radius: number
): Array<{ x: number; y: number; label: string }> {
  const dummyScores: Record<string, number> = {};
  for (const dim of dimensions) dummyScores[dim] = 1;
  return computeRadarPoints(dummyScores, 1, dimensions).map((p, i) => ({
    x: cx + p.x * (radius + 16) - 18,
    y: cy + p.y * (radius + 16) - 4,
    label: dimensions[i].replace(/_/g, " "),
  }));
}

function EvaluationPdfDocument(props: {
  evaluation: PdfEvaluation;
  rubric: PdfRubric;
  scores: PdfScoreRow[];
  brand: Brand;
  subject?: PdfPerson;
  evaluator?: PdfPerson;
}) {
  const { evaluation, rubric, scores, brand, subject, evaluator } = props;
  const color = brand.color;
  const dimensions = scores.slice(0, RADAR_MAX_DIMENSIONS).map((s) => s.criteriaName);
  const showRadar = scores.length > 0 && scores.length <= RADAR_MAX_DIMENSIONS;
  const radarScores: Record<string, number> = {};
  for (const s of scores) radarScores[s.criteriaName] = s.score;
  const radarCx = 110;
  const radarCy = 110;
  const radarRadius = 80;
  const labels = showRadar ? radarLabelPositions(dimensions, radarCx, radarCy, radarRadius) : [];
  const showLogo = !!brand.logoUrl && !brand.logoUrl.startsWith("data:image/svg+xml");

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={[styles.brandBar, { backgroundColor: color }]} />

        <View style={styles.header}>
          {showLogo && brand.logoUrl ? (
            <Image src={brand.logoUrl} style={styles.logo} />
          ) : (
            <View style={[styles.logoFallback, { backgroundColor: color }]}>
              <Text style={styles.logoFallbackText}>{brand.name.charAt(0).toUpperCase()}</Text>
            </View>
          )}
          <View style={styles.headerText}>
            <Text style={styles.orgName}>{brand.name}</Text>
            <Text style={styles.subtitle}>
              Informe de Evaluación{evaluation.version ? ` · v${evaluation.version}` : ""} ·{" "}
              {formatDate(evaluation.publishedAt)}
            </Text>
          </View>
        </View>

        <Text style={styles.title}>{rubric.title}</Text>
        <Text style={styles.subtitle}>
          {evaluation.totalScore ?? 0}/{evaluation.maxScore ?? 0} puntos
        </Text>

        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Sujeto</Text>
          <Text>{fullName(subject)}</Text>
        </View>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Evaluador</Text>
          <Text>{fullName(evaluator)}</Text>
        </View>

        {showRadar && (
          <>
            <Text style={styles.section}>Radar de criterios</Text>
            <View style={styles.radarWrap}>
              <View style={{ width: 220, height: 220, position: "relative" }}>
                <Svg viewBox="0 0 220 220" style={{ width: 220, height: 220 }}>
                  {[0.25, 0.5, 0.75, 1].map((r) => (
                    <Polygon
                      key={r}
                      points={computeGridRing(dimensions, r, radarCx, radarCy, radarRadius)}
                      fill="none"
                      stroke="#e2e8f0"
                      strokeWidth={0.5}
                    />
                  ))}
                  <Polygon
                    points={computeRadarPolygon(
                      radarScores,
                      LEVEL_MAX,
                      dimensions,
                      radarCx,
                      radarCy,
                      radarRadius
                    )}
                    fill={color}
                    fillOpacity={0.25}
                    stroke={color}
                    strokeWidth={1.5}
                  />
                </Svg>
                {labels.map((l) => (
                  <Text key={l.label} style={[styles.radarLabel, { left: l.x, top: l.y }]}>
                    {l.label}
                  </Text>
                ))}
              </View>
            </View>
          </>
        )}

        <Text style={styles.section}>Detalle de scores</Text>
        {scores.map((s, i) => (
          <View key={i} style={styles.tableRow}>
            <Text style={styles.tableCellName}>{s.criteriaName}</Text>
            <Text style={styles.tableCellScore}>
              {s.score}/{s.maxScore}
            </Text>
            <Text style={styles.tableCellComment}>{s.comment ?? ""}</Text>
          </View>
        ))}

        {evaluation.globalComment ? (
          <>
            <Text style={styles.section}>Comentario global</Text>
            <Text style={styles.comment}>{evaluation.globalComment}</Text>
          </>
        ) : null}

        <View style={styles.signature}>
          <Text style={styles.signatureName}>{fullName(evaluator)}</Text>
          <Text style={styles.subtitle}>Firma del evaluador · {formatDate(evaluation.publishedAt)}</Text>
        </View>

        <Text style={styles.footer}>Generado el {formatDate(new Date())}</Text>
      </Page>
    </Document>
  );
}

/**
 * Genera el PDF de una evaluación publicada con branding de marketing_settings.
 * Sin logo / logo SVG → cuadro de iniciales con el color de marca (default #3b82f6).
 */
export async function generateEvaluationPdf(input: {
  evaluation: PdfEvaluation;
  rubric: PdfRubric;
  scores: PdfScoreRow[];
  brand: Brand;
  subject?: PdfPerson;
  evaluator?: PdfPerson;
}): Promise<Buffer> {
  return renderToBuffer(<EvaluationPdfDocument {...input} />);
}
