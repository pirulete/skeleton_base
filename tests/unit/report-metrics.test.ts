/**
 * Unit tests de las métricas puras de /admin/reports (reportes con recharts).
 * Fixtures en memoria: cero DB. Cubre bordes — lista vacía, más días que
 * filas, empates en top-N, categorías/estados desconocidos.
 * @jest-environment node
 */
import {
  countByCategory,
  countUsersByStatus,
  groupAuditByDay,
  parseDay,
  resolveWindow,
  shortDayLabel,
  topActions,
  USER_STATUS_ORDER,
  type AuditMetricRow,
} from "@/lib/admin/report-metrics";

/** "Ahora" fijo para que la ventana de días sea determinista. */
const NOW = new Date("2026-12-28T15:00:00.000Z");

function row(action: string, entityName: string, createdAt: string): AuditMetricRow {
  return { action, entityName, createdAt };
}

describe("groupAuditByDay", () => {
  it("lista vacía → zero-fill de toda la ventana (orden ascendente)", () => {
    const series = groupAuditByDay([], 3, NOW);

    expect(series).toEqual([
      { day: "2026-12-26", label: "26/12", count: 0 },
      { day: "2026-12-27", label: "27/12", count: 0 },
      { day: "2026-12-28", label: "28/12", count: 0 },
    ]);
  });

  it("agrupa por día UTC, ignora filas fuera de la ventana y fechas inválidas", () => {
    const rows = [
      row("LOGIN", "user", "2026-12-28T10:00:00.000Z"),
      row("LOGOUT", "user", "2026-12-28T23:59:59.000Z"), // mismo día
      row("LOGIN", "user", "2026-12-26T00:00:00.000Z"), // límite de la ventana
      row("LOGIN", "user", "2026-12-20T12:00:00.000Z"), // fuera de la ventana
      row("LOGIN", "user", "no-es-fecha"), // inválida
    ];

    const series = groupAuditByDay(rows, 3, NOW);

    expect(series.map((d) => d.count)).toEqual([1, 0, 2]);
    expect(series[0]).toEqual({ day: "2026-12-26", label: "26/12", count: 1 });
  });

  it("más días que filas → días sin actividad en 0 (nunca trunca el eje)", () => {
    const series = groupAuditByDay([row("LOGIN", "user", "2026-12-28T10:00:00.000Z")], 30, NOW);

    expect(series).toHaveLength(30);
    expect(series[0].count).toBe(0);
    expect(series[series.length - 1]).toEqual({
      day: "2026-12-28",
      label: "28/12",
      count: 1,
    });
  });

  it("days=0 → [] (sin window vacía de un solo elemento)", () => {
    expect(groupAuditByDay([], 0, NOW)).toEqual([]);
  });

  it("tolera createdAt como Date y como string ISO", () => {
    const rows: AuditMetricRow[] = [
      { action: "LOGIN", entityName: "user", createdAt: new Date("2026-12-28T10:00:00.000Z") },
      row("LOGIN", "user", "2026-12-28T11:00:00.000Z"),
    ];

    expect(groupAuditByDay(rows, 1, NOW)[0].count).toBe(2);
  });
});

describe("countByCategory", () => {
  it("lista vacía → [] (la página muestra empty state)", () => {
    expect(countByCategory([])).toEqual([]);
  });

  it("mapea la taxonomía oficial: action específico y genérico+entity", () => {
    const rows = [
      row("LOGIN", "user", "2026-12-28T10:00:00.000Z"), // auth (actions)
      row("TERMS_ACCEPTED", "terms_versions", "2026-12-28T10:00:00.000Z"), // auth
      row("CREATE", "marketing_page", "2026-12-28T10:00:00.000Z"), // content (genérico+entity)
      row("CREATE", "user", "2026-12-28T10:00:00.000Z"), // users
    ];

    const categories = countByCategory(rows);

    expect(categories).toEqual(
      expect.arrayContaining([
        { id: "auth", label: "Autenticación", count: 2 },
        { id: "content", label: "Contenido", count: 1 },
        { id: "users", label: "Usuarios", count: 1 },
      ])
    );
    expect(categories.reduce((sum, c) => sum + c.count, 0)).toBe(4);
    // `other` no aparece: todo matchea una categoría conocida.
    expect(categories.some((c) => c.id === "other")).toBe(false);
  });

  it("acción futura sin categorizar y entity desconocida caen en `other`", () => {
    const rows = [
      row("FUTURE_ACTION", "user", "2026-12-28T10:00:00.000Z"),
      row("CREATE", "tabla_inexistente", "2026-12-28T10:00:00.000Z"),
    ];

    expect(countByCategory(rows)).toEqual([
      { id: "other", label: "Otros", count: 2 },
    ]);
  });

  it("ordena por count desc y desempata por el orden estable de la taxonomía", () => {
    const rows = [
      row("SECURITY_EVENT", "system", "2026-12-28T10:00:00.000Z"),
      row("SECURITY_EVENT", "system", "2026-12-28T11:00:00.000Z"),
      row("CREATE", "marketing_page", "2026-12-28T10:00:00.000Z"),
      row("LOGIN", "user", "2026-12-28T10:00:00.000Z"),
    ];

    const categories = countByCategory(rows);

    expect(categories[0]).toEqual({ id: "security", label: "Seguridad", count: 2 });
    // Empate en 1: desempate por índice de la taxonomía → auth (0) antes
    // que content (2), sin depender del orden de llegada de las filas.
    expect(categories.slice(1).map((c) => c.id)).toEqual(["auth", "content"]);
  });
});

describe("topActions", () => {
  it("lista vacía → [] y n=0 → []", () => {
    expect(topActions([], 10)).toEqual([]);
    expect(topActions([row("LOGIN", "user", "2026-12-28T10:00:00.000Z")], 0)).toEqual([]);
  });

  it("ordena por count desc con desempate alfabético determinista", () => {
    const rows = [
      row("CREATE", "user", "2026-12-28T10:00:00.000Z"),
      row("CREATE", "user", "2026-12-28T11:00:00.000Z"),
      row("LOGIN", "user", "2026-12-28T10:00:00.000Z"),
      row("UPDATE", "user", "2026-12-28T10:00:00.000Z"),
      row("UPDATE", "user", "2026-12-28T11:00:00.000Z"),
      row("DELETE", "user", "2026-12-28T10:00:00.000Z"),
    ];

    expect(topActions(rows, 10)).toEqual([
      { label: "CREATE", count: 2 },
      { label: "UPDATE", count: 2 },
      { label: "DELETE", count: 1 },
      { label: "LOGIN", count: 1 },
    ]);
  });

  it("empate en el corte del top-N → siempre corta en el mismo lugar", () => {
    const rows = [
      row("A", "x", "2026-12-28T10:00:00.000Z"),
      row("A", "x", "2026-12-28T11:00:00.000Z"),
      row("A", "x", "2026-12-28T12:00:00.000Z"),
      row("B", "x", "2026-12-28T10:00:00.000Z"),
      row("B", "x", "2026-12-28T11:00:00.000Z"),
      row("B", "x", "2026-12-28T12:00:00.000Z"),
      row("C", "x", "2026-12-28T10:00:00.000Z"),
      row("C", "x", "2026-12-28T11:00:00.000Z"),
      row("C", "x", "2026-12-28T12:00:00.000Z"),
    ];

    expect(topActions(rows, 2)).toEqual([
      { label: "A", count: 3 },
      { label: "B", count: 3 },
    ]);
  });

  it("n mayor que acciones distintas → devuelve todas", () => {
    const rows = [row("LOGIN", "user", "2026-12-28T10:00:00.000Z")];

    expect(topActions(rows, 50)).toEqual([{ label: "LOGIN", count: 1 }]);
  });

  it("action vacío → label fallback honesto", () => {
    const rows = [row("   ", "user", "2026-12-28T10:00:00.000Z")];

    expect(topActions(rows, 5)).toEqual([{ label: "(sin acción)", count: 1 }]);
  });
});

describe("countUsersByStatus", () => {
  it("lista vacía → los 3 estados del enum en 0 (patrón countUsersByRole)", () => {
    expect(countUsersByStatus([])).toEqual([
      { status: "TEMPORARY", count: 0 },
      { status: "ACTIVE", count: 0 },
      { status: "LOCKED", count: 0 },
    ]);
  });

  it("cuenta estados conocidos manteniendo el orden del enum", () => {
    const rows = [
      { status: "ACTIVE" },
      { status: "ACTIVE" },
      { status: "LOCKED" },
      { status: "TEMPORARY" },
    ];

    expect(countUsersByStatus(rows)).toEqual([
      { status: "TEMPORARY", count: 1 },
      { status: "ACTIVE", count: 2 },
      { status: "LOCKED", count: 1 },
    ]);
  });

  it("estado fuera del enum (varchar) → se muestra al final, nunca se oculta", () => {
    const rows = [{ status: "SUSPENDED" }, { status: "ACTIVE" }, { status: "SUSPENDED" }];

    const series = countUsersByStatus(rows);

    expect(series).toEqual([
      { status: "TEMPORARY", count: 0 },
      { status: "ACTIVE", count: 1 },
      { status: "LOCKED", count: 0 },
      { status: "SUSPENDED", count: 2 },
    ]);
    expect(series.map((s) => s.status)).toHaveLength(4);
  });

  it("status vacío → fallback honesto", () => {
    expect(countUsersByStatus([{ status: "" }])).toEqual([
      { status: "TEMPORARY", count: 0 },
      { status: "ACTIVE", count: 0 },
      { status: "LOCKED", count: 0 },
      { status: "(sin estado)", count: 1 },
    ]);
  });

  it("USER_STATUS_ORDER documenta los 3 estados del enum", () => {
    expect([...USER_STATUS_ORDER]).toEqual(["TEMPORARY", "ACTIVE", "LOCKED"]);
  });
});

describe("parseDay (YYYY-MM-DD → 00:00 UTC)", () => {
  it("fecha válida → medianoche UTC del día", () => {
    const d = parseDay("2026-12-28");
    expect(d).not.toBeNull();
    expect(d!.toISOString()).toBe("2026-12-28T00:00:00.000Z");
  });

  it("vacío/null/inválido → null (nunca lanza)", () => {
    expect(parseDay(undefined)).toBeNull();
    expect(parseDay(null)).toBeNull();
    expect(parseDay("")).toBeNull();
    expect(parseDay("28-12-2026")).toBeNull();
    expect(parseDay("2026-12-28T10:00:00Z")).toBeNull();
    expect(parseDay("2026-13-45")).toBeNull();
  });
});

describe("resolveWindow (filtros de reportes)", () => {
  const now = new Date("2026-06-15T13:45:00Z");

  it("sin fechas → últimos 30 días terminando hoy (UTC)", () => {
    const w = resolveWindow(undefined, undefined, now);
    expect(w.days).toBe(30);
    expect(w.to.toISOString()).toBe("2026-06-15T00:00:00.000Z");
    expect(w.from.toISOString()).toBe("2026-05-17T00:00:00.000Z");
    expect(w.toEndOfDay.getTime()).toBe(w.to.getTime() + 86_400_000 - 1);
    expect(w.invalid).toBe(false);
  });

  it("rango válido → se respeta (desde ≤ hasta)", () => {
    const w = resolveWindow("2026-06-01", "2026-06-10", now);
    expect(w.from.toISOString()).toBe("2026-06-01T00:00:00.000Z");
    expect(w.to.toISOString()).toBe("2026-06-10T00:00:00.000Z");
    expect(w.days).toBe(10);
    expect(w.invalid).toBe(false);
  });

  it("rango de1 día → days=1", () => {
    expect(resolveWindow("2026-06-10", "2026-06-10", now).days).toBe(1);
  });

  it("fechas mal formadas → invalid=true + default (nunca un rango inventado)", () => {
    const w = resolveWindow("no-fecha", undefined, now);
    expect(w.invalid).toBe(true);
    expect(w.days).toBe(30); // default
  });

  it("rango invertido (desde > hasta) → invalid=true + default", () => {
    const w = resolveWindow("2026-06-20", "2026-06-01", now);
    expect(w.invalid).toBe(true);
    expect(w.days).toBe(30);
  });

  it("hasta en el futuro funciona (rango abierto hacia adelante)", () => {
    const w = resolveWindow("2026-06-01", "2026-12-31", now);
    expect(w.invalid).toBe(false);
    expect(w.days).toBe(214);
  });
});

describe("shortDayLabel", () => {
  it("dd/MM en UTC", () => {
    expect(shortDayLabel(new Date("2026-01-05T00:00:00Z"))).toBe("05/01");
    expect(shortDayLabel(new Date("2026-12-28T23:59:59Z"))).toBe("28/12");
  });
});
