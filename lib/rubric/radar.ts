/**
 * Polígono radar parametrizado por criterios (Fase R, ND-11).
 * Función PURA — sin imports server-side ni de renderer. El renderer (SVG web
 * o react-pdf en R2) solo dibuja; el cómpute vive acá y es unit-testable.
 *
 * Convención: computeRadarPoints devuelve puntos en espacio unitario [-1,1]
 * (radio 1 = maxScore). computeRadarPolygon los mapea a coordenadas SVG
 * (cx, cy, radius) y devuelve el string `points` para <polygon>.
 *
 * ND-11: `dimensions` = nombres de criterios (el origen tenía 6 dimensiones
 * de categoría fijas — fuera de dominio, no se portan). Eje =
 * criterio, valor = score del nivel (0..4), normalizador maxScore = 4.
 */

export type RadarPoint = { x: number; y: number };

/**
 * Calcula un vértice por dimensión en espacio unitario.
 * - Orden: `dimensions`, empezando en el tope (ángulo -90°) y en sentido horario.
 * - Cada dimensión se normaliza a score/maxScore, clamp [0,1].
 * - Dimension ausente → 0 (centro). maxScore ≤ 0 → todos en el centro.
 */
export function computeRadarPoints(
  scores: Record<string, number>,
  maxScore: number,
  dimensions: string[]
): RadarPoint[] {
  const n = dimensions.length;
  if (maxScore <= 0) {
    return dimensions.map(() => ({ x: 0, y: 0 }));
  }
  return dimensions.map((dim, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    const raw = scores[dim] ?? 0;
    const ratio = Math.min(1, Math.max(0, raw / maxScore));
    return { x: Math.cos(angle) * ratio, y: Math.sin(angle) * ratio };
  });
}

/**
 * String `points` para <polygon> SVG: mapea los puntos unitarios a
 * coordenadas absolutas centradas en (cx, cy) con el radio dado.
 */
export function computeRadarPolygon(
  scores: Record<string, number>,
  maxScore: number,
  dimensions: string[],
  cx: number,
  cy: number,
  radius: number
): string {
  return computeRadarPoints(scores, maxScore, dimensions)
    .map((p) => `${(cx + p.x * radius).toFixed(2)},${(cy + p.y * radius).toFixed(2)}`)
    .join(" ");
}

/** Polígono de rejilla (grid ring) para un radio relativo r ∈ (0,1]. */
export function computeGridRing(
  dimensions: string[],
  r: number,
  cx: number,
  cy: number,
  radius: number
): string {
  return computeRadarPolygon(
    Object.fromEntries(dimensions.map((d) => [d, r])),
    1,
    dimensions,
    cx,
    cy,
    radius
  );
}
