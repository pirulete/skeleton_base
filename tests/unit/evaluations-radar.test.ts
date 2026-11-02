/**
 * Unit — radar puro parametrizado por criterios (Fase R, ND-11 / AC2).
 * Cubre: vértices unitarios, arranque −90° horario, clamp [0,1], dimensión
 * ausente → centro, maxScore ≤ 0 → centro, snapshot de computeRadarPolygon /
 * computeGridRing y la aserción de que el archivo no importa react/PDF ni db.
 * @jest-environment node
 */
import * as fs from "fs";
import * as path from "path";
import {
  computeGridRing,
  computeRadarPoints,
  computeRadarPolygon,
} from "@/lib/rubric/radar";

const DIMS = ["c1", "c2", "c3", "c4", "c5", "c6"];

/** Round a 4 decimales para comparaciones de punto flotante. */
function r4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

describe("computeRadarPoints", () => {
  it("6 dimensiones: arranque en el tope (−90°) y en sentido horario", () => {
    const points = computeRadarPoints({ c1: 4, c2: 4, c3: 4, c4: 4, c5: 4, c6: 4 }, 4, DIMS);
    expect(points).toHaveLength(6);

    // i=0 → ángulo −90° → (0, −1); i=1 → −30° → (cos, sin) = (0.8660, −0.5).
    expect(r4(points[0].x)).toBe(0);
    expect(r4(points[0].y)).toBe(-1);
    expect(r4(points[1].x)).toBe(0.866);
    expect(r4(points[1].y)).toBe(-0.5);

    // Todos los vértices en el radio 1 (score = maxScore).
    for (const p of points) {
      expect(r4(Math.hypot(p.x, p.y))).toBe(1);
    }
  });

  it("normaliza a score/maxScore con clamp [0,1]", () => {
    const points = computeRadarPoints({ c1: 8, c2: -3, c3: 2 }, 4, ["c1", "c2", "c3"]);
    expect(r4(Math.hypot(points[0].x, points[0].y))).toBe(1); // 8/4 > 1 → clamp 1
    expect(r4(Math.hypot(points[1].x, points[1].y))).toBe(0); // negativo → clamp 0
    expect(r4(Math.hypot(points[2].x, points[2].y))).toBe(0.5); // 2/4
  });

  it("dimensión ausente → centro (0,0)", () => {
    const points = computeRadarPoints({ c1: 4 }, 4, ["c1", "c2"]);
    expect(r4(points[0].x)).toBe(0);
    expect(r4(points[0].y)).toBe(-1);
    expect(r4(points[1].x)).toBe(0);
    expect(r4(points[1].y)).toBe(0);
  });

  it("maxScore ≤ 0 → todos al centro", () => {
    expect(computeRadarPoints({ c1: 4 }, 0, ["c1", "c2"])).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ]);
    expect(computeRadarPoints({ c1: 4 }, -1, ["c1"])).toEqual([{ x: 0, y: 0 }]);
  });

  it("sin dimensiones → []", () => {
    expect(computeRadarPoints({}, 4, [])).toEqual([]);
  });
});

describe("computeRadarPolygon (snapshot string)", () => {
  it("2 dimensiones mapeadas a coordenadas absolutas (cx, cy, radius)", () => {
    const points = computeRadarPolygon({ c1: 1, c2: 1 }, 1, ["c1", "c2"], 50, 50, 50);
    // i=0 → (50, 0); i=1 → (50, 100)
    expect(points).toBe("50.00,0.00 50.00,100.00");
  });

  it("score a mitad de camino → punto a media distancia del centro", () => {
    const points = computeRadarPolygon({ c1: 2 }, 4, ["c1"], 50, 50, 50);
    expect(points).toBe("50.00,25.00"); // 50 + (−1 × 0.5 × 50)
  });
});

describe("computeGridRing", () => {
  it("ring relativo r ∈ (0,1] = radio uniforme en todas las dimensiones", () => {
    expect(computeGridRing(["c1", "c2"], 0.5, 50, 50, 50)).toBe("50.00,25.00 50.00,75.00");
    expect(computeGridRing(["c1", "c2"], 1, 50, 50, 50)).toBe("50.00,0.00 50.00,100.00");
  });
});

describe("pureza del módulo (AC2: cero imports de react/PDF/db)", () => {
  const source = fs.readFileSync(path.join(process.cwd(), "lib", "rubric", "radar.ts"), "utf-8");

  it("ninguna línea de import referencia react, pdf o @/lib/db", () => {
    const importLines = source
      .split("\n")
      .filter((line) => line.trim().startsWith("import"))
      .join("\n");
    expect(importLines).not.toMatch(/react|pdf/i);
    expect(importLines).not.toMatch(/@\/lib\/db/);
    expect(importLines).not.toMatch(/next/);
  });

  it("ND-11: sin RADAR_DIMENSIONS (constante de dominio del origen)", () => {
    expect(source).not.toContain("RADAR_DIMENSIONS");
    expect(source).not.toContain("RadarDimension");
  });
});
