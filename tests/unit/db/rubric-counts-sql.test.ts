/**
 * Unit — SQL de los conteos correlacionados de listRubrics (Fase R1a).
 * Regresión drizzle-orm 0.45.2 (misma lección que galleryCountFields): el
 * builder re-renderiza los objetos columna `sql` SIN calificar la tabla
 * dentro del builder → subquery auto-referenciada → count siempre 0. La
 * correlación vive como SQL literal calificado y este test la verifica en el
 * SQL renderizado contra el builder REAL (sin db mockeado).
 * @jest-environment node
 */
import { db } from "@/lib/db";
import { rubrics } from "@/lib/db/schema";
import { rubricCountFields } from "@/lib/db/queries/rubric";

describe("rubricCountFields (listRubrics criteriaCount/levelCount)", () => {
  it("la correlación del subquery queda calificada en el SQL del builder", () => {
    const { sql } = db.select(rubricCountFields).from(rubrics).toSQL();

    expect(sql).toContain(`"rubric_criteria"."rubric_id" = "rubrics"."id"`);
    expect(sql).toContain(`"rubric_levels"."rubric_id" = "rubrics"."id"`);
    // Firma del bug de drizzle 0.45.2 con columnas interpoladas: count = 0.
    expect(sql).not.toContain(`where "rubric_id" = "id"`);
    expect(sql).not.toContain(`where "id" = "id"`);
  });
});
