/**
 * Unit — Máscara de PII (Fase 4, Ley 21.719).
 * @jest-environment node
 */
import { PII_PATTERNS, filterPII, maskPiiDeep, safeLogText } from "@/lib/pii/mask";

describe("filterPII — patrones", () => {
  it("enmascara emails", () => {
    const r = filterPII("contacto a ana.torres@ejemplo.cl para coordinar");
    expect(r.hasPII).toBe(true);
    expect(r.filteredText).toContain("[EMAIL_PROTEGIDO]");
    expect(r.filteredText).not.toContain("ana.torres@ejemplo.cl");
    expect(r.masksFound.map((m) => m.type)).toContain("EMAIL");
  });

  it("enmascara RUT chileno (con y sin puntos)", () => {
    for (const rut of ["12.345.678-9", "12345678-5"]) {
      const r = filterPII(`RUT ${rut} del titular`);
      expect(r.filteredText).toContain("[RUT_PROTEGIDO]");
      expect(r.filteredText).not.toContain(rut);
    }
  });

  it("enmascara tarjetas de 16 dígitos con espacios o guiones", () => {
    for (const card of ["4111 1111 1111 1111", "4111-1111-1111-1111"]) {
      const r = filterPII(`pago con ${card}`);
      expect(r.filteredText).toContain("[TARJETA_PROTEGIDA]");
      expect(r.filteredText).not.toContain(card);
    }
  });

  it("enmascara teléfono chileno", () => {
    const r = filterPII("cel +56 9 8765 4321");
    expect(r.filteredText).toContain("[TELEFONO_PROTEGIDO]");
    expect(r.filteredText).not.toContain("8765");
  });

  it("enmascara número de cuenta con etiqueta", () => {
    const r = filterPII("cuenta: 12345678901");
    expect(r.filteredText).toContain("[CUENTA_PROTEGIDA]");
    expect(r.filteredText).not.toContain("12345678901");
  });

  it("texto sin PII → sin cambios y hasPII=false", () => {
    const text = "El build falló en el gate unit_tests (timeout 600s)";
    const r = filterPII(text);
    expect(r.hasPII).toBe(false);
    expect(r.filteredText).toBe(text);
    expect(r.masksFound).toEqual([]);
  });

  it("múltiples tipos en el mismo texto (dedup por tipo)", () => {
    const r = filterPII("ana@x.com y pepito@x.com con RUT 12.345.678-9");
    const types = r.masksFound.map((m) => m.type);
    expect(types).toContain("EMAIL");
    expect(types).toContain("RUT");
    // dedup: dos emails → un solo registro EMAIL
    expect(types.filter((t) => t === "EMAIL")).toHaveLength(1);
    expect(r.filteredText.match(/\[EMAIL_PROTEGIDO\]/g)).toHaveLength(2);
  });

  it("el resultado NUNCA expone el dato original", () => {
    const r = filterPII("clave: ana@x.com");
    expect(JSON.stringify(r.masksFound)).not.toContain("ana@x.com");
  });

  it("regex con flag `g` es reutilizable entre llamadas (lastIndex reseteado)", () => {
    const a = filterPII("ana@x.com");
    const b = filterPII("luis@x.com");
    expect(a.filteredText).toContain("[EMAIL_PROTEGIDO]");
    expect(b.filteredText).toContain("[EMAIL_PROTEGIDO]");
    expect(PII_PATTERNS.every((p) => p.regex.global)).toBe(true);
  });
});

describe("safeLogText", () => {
  it("devuelve el MISMO string cuando no hay PII (coste cero)", () => {
    const text = "Error interno del servidor";
    expect(safeLogText(text)).toBe(text);
    expect(safeLogText(text)).toBe(text); // segunda llamada igual (lastIndex)
  });

  it("enmascara cuando hay PII", () => {
    expect(safeLogText("falló para ana@x.com")).toBe(
      "falló para [EMAIL_PROTEGIDO]"
    );
  });

  it("segunda llamada consecutiva con PII también filtra (estado limpio)", () => {
    expect(safeLogText("a@b.co")).toContain("[EMAIL_PROTEGIDO]");
    expect(safeLogText("c@d.co")).toContain("[EMAIL_PROTEGIDO]");
  });
});

describe("maskPiiDeep", () => {
  it("recorre objects y arrays preservando la forma", () => {
    const input = {
      msg: "email ana@x.com",
      nested: { rut: "12.345.678-9", list: ["tel +56 9 1234 5678", "ok"] },
      count: 3,
      flag: true,
      missing: null,
    };
    const out = maskPiiDeep(input);
    expect(out.msg).toBe("email [EMAIL_PROTEGIDO]");
    expect(out.nested.rut).toBe("[RUT_PROTEGIDO]");
    expect(out.nested.list[0]).toBe("tel [TELEFONO_PROTEGIDO]");
    expect(out.nested.list[1]).toBe("ok");
    // hojas no-string intactas
    expect(out.count).toBe(3);
    expect(out.flag).toBe(true);
    expect(out.missing).toBeNull();
    // forma preservada
    expect(Object.keys(out)).toEqual(Object.keys(input));
    expect(Object.keys(out.nested)).toEqual(Object.keys(input.nested));
  });

  it("no muta el input", () => {
    const input = { msg: "ana@x.com" };
    maskPiiDeep(input);
    expect(input.msg).toBe("ana@x.com");
  });
});
