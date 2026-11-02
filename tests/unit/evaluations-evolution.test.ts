/**
 * Unit — evolución pura del sujeto (Fase R, technical-design §4.3 / D5).
 * computeTrend (up/down/stable) + groupByRubric.
 * @jest-environment node
 */
import { computeTrend, groupByRubric } from "@/lib/rubric/evolution";

describe("computeTrend", () => {
  it("<2 puntos → stable (no hay comparación)", () => {
    expect(computeTrend([])).toBe("stable");
    expect(computeTrend([10])).toBe("stable");
  });

  it("sube / baja según el último vs el anterior", () => {
    expect(computeTrend([4, 8])).toBe("up");
    expect(computeTrend([8, 4])).toBe("down");
    expect(computeTrend([4, 6, 12])).toBe("up");
    expect(computeTrend([4, 12, 6])).toBe("down");
  });

  it("igualdad exacta → stable", () => {
    expect(computeTrend([6, 6])).toBe("stable");
    expect(computeTrend([6, 6, 6])).toBe("stable");
  });

  it("solo compara los últimos dos puntos", () => {
    expect(computeTrend([1, 10, 5])).toBe("down"); // 1 → 10 se ignora
  });
});

describe("groupByRubric", () => {
  it("agrupa preservando el orden de entrada", () => {
    const items = [
      { rubricId: "r1", id: "e1" },
      { rubricId: "r2", id: "e2" },
      { rubricId: "r1", id: "e3" },
    ];
    const groups = groupByRubric(items);
    expect(Object.keys(groups)).toEqual(["r1", "r2"]);
    expect(groups.r1.map((i) => i.id)).toEqual(["e1", "e3"]);
    expect(groups.r2.map((i) => i.id)).toEqual(["e2"]);
  });

  it("omite items sin rubricId", () => {
    const groups = groupByRubric([{ rubricId: "", id: "e1" }, { rubricId: "r1", id: "e2" }]);
    expect(Object.keys(groups)).toEqual(["r1"]);
    expect(groups.r1).toHaveLength(1);
  });

  it("lista vacío → objeto vacío", () => {
    expect(groupByRubric([])).toEqual({});
  });
});
