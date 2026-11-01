/**
 * Unit — SQL de los conteos correlacionados de listGalleries.
 * Regresión drizzle-orm 0.45.2: el builder re-renderiza los objetos columna
 * de los campos `sql` sin calificar la tabla (`where "gallery_id" = "id"`
 * → auto-referencia dentro del subquery → imageCount siempre 0 en el
 * listado admin). La correlación vive como SQL literal calificado
 * (`galleryCountFields`) y este test la verifica en el SQL renderizado.
 * @jest-environment node
 */
import { db } from "@/lib/db";
import { galleries } from "@/lib/db/schema";
import { galleryCountFields } from "@/lib/db/queries/galleries";

describe("galleryCountFields (listGalleries imageCount/activeImageCount)", () => {
  it("la correlación del subquery queda calificada en el SQL del builder", () => {
    const { sql } = db.select(galleryCountFields).from(galleries).toSQL();
    expect(sql).toContain(`"gallery_images"."gallery_id" = "galleries"."id"`);
    expect(sql).toContain(`"gallery_images"."is_active" = true`);
    // Firma del bug de drizzle 0.45.2 con columnas interpoladas: count = 0.
    expect(sql).not.toContain(`where "gallery_id" = "id"`);
  });
});
