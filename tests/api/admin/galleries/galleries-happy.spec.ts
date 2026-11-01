/**
 * Happy-path de Galerías admin (SQL real contra NeonDB).
 * Cubre: GET 200 + shape, POST 201 + SELECT fila + 409 key duplicada,
 * PATCH 200 + DB + 400, upload por `url` 201 + 409 unique(galleryId,url) +
 * 400 host ajeno + tope 20, reorder/toggle, DELETE imagen/borrado y DELETE
 * galería con cascade (URLs sin `/galleries/` → sin blobDelete, D10).
 * Skips ambientales documentados (convención Fase B):
 *  - sin DATABASE_URL → todo el archivo (SQL real);
 *  - servidor no disponible en BASE_URL;
 *  - migración 0007 sin apply (tabla galleries ausente en information_schema).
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

const ADMIN_EMAIL = `admin-galleries-${Date.now()}@test.local`;
const ADMIN_PASSWORD = "TestPass123!";
const SUFFIX = Date.now();
const GALLERY_KEY = `happy-gal-${SUFFIX}`;
// URL externa SIN `/galleries/` → la usa la media library: D10 no la toca en DELETE.
const FOREIGN_URL = `https://test-bucket.public.blob.vercel-storage.com/happy/${SUFFIX}.png`;

type Json = Record<string, any>;

test.describe("Admin galleries — happy-path", () => {
  const HAS_DB = Boolean(process.env.DATABASE_URL);
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL (SQL real contra NeonDB)", () => {});
    return;
  }

  let tableReady = false;
  let ctx: Awaited<ReturnType<typeof createAdminContext>> | null = null;
  // true solo cuando la prueba final (:248) completó su DELETE — ver afterAll.
  let cascadeTestDone = false;

  test.beforeAll(async () => {
    // Verificación de columna post-migración (regla AGENTS.md): el migrador
    // puede reportar éxito sin ejecutar el SQL → skip explícito si falta.
    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'galleries' AND column_name = 'key'`
    );
    tableReady = rows.length > 0;
    if (!tableReady) return;

    await createUser({ role: "ADMIN", email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    ctx = await createAdminContext(ADMIN_EMAIL, ADMIN_PASSWORD);
  });

  test.afterAll(async () => {
    await ctx?.dispose();
    // Con retries, Playwright ejecuta afterAll en el worker viejo ANTES del
    // retry (el retry corre en un worker nuevo que re-ejecuta beforeAll):
    // borrar la galería aquí destruiría el estado del reintento de :248.
    // Si :248 pasó, ella misma ya borró su galería; este DELETE es red de
    // seguridad y solo se arma cuando la prueba final completó.
    if (tableReady && cascadeTestDone) {
      const pool = getPool();
      await pool.query(`DELETE FROM galleries WHERE key LIKE $1`, [`happy-gal-%`]);
    }
    await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
  });

  test("GET 200 {galleries,total} + 400 en query inválida", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0007 sin apply (tabla galleries ausente) — ejecutar pnpm run db:migrate");

    const res = await ctx!.get("/api/admin/galleries?limit=5&offset=0");
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.galleries)).toBe(true);
    expect(body.galleries.length).toBeLessThanOrEqual(5);
    expect(typeof body.total).toBe("number");

    const bad = await ctx!.get("/api/admin/galleries?limit=999");
    expect(bad.status()).toBe(400);
  });

  test("POST 201 + fila en DB + 409 key duplicada + PATCH 200", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0007 sin apply (tabla galleries ausente) — ejecutar pnpm run db:migrate");

    const res = await ctx!.post("/api/admin/galleries", {
      data: { key: GALLERY_KEY, name: "Happy Gallery", description: "Creada por test" },
    });
    expect(res.status()).toBe(201);
    const { gallery } = await res.json();
    expect(gallery.key).toBe(GALLERY_KEY);

    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT id, key, name FROM galleries WHERE id = $1`,
      [gallery.id]
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].key).toBe(GALLERY_KEY);

    // 409: key duplicada (UNIQUE del driver → 23505)
    const dup = await ctx!.post("/api/admin/galleries", {
      data: { key: GALLERY_KEY, name: "Otra" },
    });
    expect(dup.status()).toBe(409);

    // 400: payload inválido (Zod)
    const invalid = await ctx!.post("/api/admin/galleries", { data: { key: "NO SLUG", name: "" } });
    expect(invalid.status()).toBe(400);

    // PATCH 200 + persistencia real (D9: key inmutable)
    const patch = await ctx!.patch(`/api/admin/galleries/${gallery.id}`, {
      data: { name: "Renombrada" },
    });
    expect(patch.status()).toBe(200);
    expect((await patch.json()).gallery.name).toBe("Renombrada");

    const { rows: after } = await pool.query(`SELECT key, name FROM galleries WHERE id = $1`, [
      gallery.id,
    ]);
    expect(after[0].key).toBe(GALLERY_KEY);
    expect(after[0].name).toBe("Renombrada");

    // 400: PATCH sin campos
    const emptyPatch = await ctx!.patch(`/api/admin/galleries/${gallery.id}`, { data: {} });
    expect(emptyPatch.status()).toBe(400);
  });

  test("upload por url: 201 → 409 unique → tope 20 → 400 host ajeno", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0007 sin apply (tabla galleries ausente) — ejecutar pnpm run db:migrate");

    const list = await ctx!.get(`/api/admin/galleries?search=${GALLERY_KEY}`);
    expect(list.status()).toBe(200);
    const found = (await list.json()).galleries.find((g: Json) => g.key === GALLERY_KEY);
    expect(found).toBeTruthy();
    const galleryId = found.id as string;

    // 400: sin file ni url
    const none = await ctx!.post(`/api/admin/galleries/${galleryId}/images`, {
      form: { alt: "sin origen" },
    });
    expect(none.status()).toBe(400);

    // 400: ambos file y url (XOR)
    const both = await ctx!.post(`/api/admin/galleries/${galleryId}/images`, {
      multipart: {
        file: { name: "x.png", mimeType: "image/png", buffer: Buffer.from("fake") },
        url: FOREIGN_URL,
      },
    });
    expect(both.status()).toBe(400);

    // 400: host fuera de la allowlist blob (D4)
    const evil = await ctx!.post(`/api/admin/galleries/${galleryId}/images`, {
      form: { url: "https://evil.com/x.png" },
    });
    expect(evil.status()).toBe(400);

    // 201: upload por url (sin token de storage) + fila real en gallery_images
    const up = await ctx!.post(`/api/admin/galleries/${galleryId}/images`, {
      form: { url: FOREIGN_URL, alt: "Foto feliz" },
    });
    expect(up.status()).toBe(201);
    const { image } = await up.json();
    expect(image.url).toBe(FOREIGN_URL);
    expect(image.isActive).toBe(true);

    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT id, alt FROM gallery_images WHERE id = $1`,
      [image.id]
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].alt).toBe("Foto feliz");

    // 409: misma url en la misma galería (UNIQUE(galleryId,url))
    const dup = await ctx!.post(`/api/admin/galleries/${galleryId}/images`, {
      form: { url: FOREIGN_URL },
    });
    expect(dup.status()).toBe(409);

    // Tope de 20: relleno directo por SQL (20 filas ya creadas por el INSERT
    // de arriba → añadimos hasta 20) y el endpoint debe responder 400.
    await pool.query(
      `INSERT INTO gallery_images (id, gallery_id, url, alt, sort_order, is_active)
       SELECT gen_random_uuid(), $1, 'https://test-bucket.public.blob.vercel-storage.com/fill/' || i || '.png',
              '', i, true
       FROM generate_series(1, 19) AS i
       ON CONFLICT DO NOTHING`,
      [galleryId]
    );
    const full = await ctx!.post(`/api/admin/galleries/${galleryId}/images`, {
      form: { url: `https://test-bucket.public.blob.vercel-storage.com/extra-${SUFFIX}.png` },
    });
    expect(full.status()).toBe(400);
  });

  test("PATCH imagen: reorder swap + toggle isActive; DELETE 200 → 404", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0007 sin apply (tabla galleries ausente) — ejecutar pnpm run db:migrate");

    const list = await ctx!.get(`/api/admin/galleries?search=${GALLERY_KEY}`);
    const found = (await list.json()).galleries.find((g: Json) => g.key === GALLERY_KEY);
    const galleryId = found.id as string;

    const detail = await ctx!.get(`/api/admin/galleries/${galleryId}`);
    expect(detail.status()).toBe(200);
    const { images } = await detail.json();
    expect(images.length).toBeGreaterThanOrEqual(1);
    const target = images.find((i: Json) => i.url === FOREIGN_URL);
    expect(target).toBeTruthy();

    // Toggle isActive → false
    const toggle = await ctx!.patch(
      `/api/admin/galleries/${galleryId}/images/${target.id}`,
      { data: { isActive: false } }
    );
    expect(toggle.status()).toBe(200);
    expect((await toggle.json()).image.isActive).toBe(false);

    // 404: imagen que no pertenece a la galería
    const orphan = await ctx!.patch(
      `/api/admin/galleries/${galleryId}/images/00000000-0000-0000-0000-000000000000`,
      { data: { alt: "x" } }
    );
    expect(orphan.status()).toBe(404);

    // 400: PATCH sin campos
    const empty = await ctx!.patch(
      `/api/admin/galleries/${galleryId}/images/${target.id}`,
      { data: {} }
    );
    expect(empty.status()).toBe(400);

    // DELETE → 200 (URL ajena a /galleries/ → sin blobDelete, D10) → 404 al repetir
    const del = await ctx!.delete(`/api/admin/galleries/${galleryId}/images/${target.id}`);
    expect(del.status()).toBe(200);
    expect(await del.json()).toEqual({ ok: true });

    const pool = getPool();
    const { rows } = await pool.query(`SELECT id FROM gallery_images WHERE id = $1`, [target.id]);
    expect(rows).toHaveLength(0);

    const again = await ctx!.delete(`/api/admin/galleries/${galleryId}/images/${target.id}`);
    expect(again.status()).toBe(404);
  });

  test("GET 404 sin galería; DELETE galería 200 + cascade de imágenes", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0007 sin apply (tabla galleries ausente) — ejecutar pnpm run db:migrate");

    const missing = await ctx!.get(`/api/admin/galleries/00000000-0000-0000-0000-000000000000`);
    expect(missing.status()).toBe(404);

    const list = await ctx!.get(`/api/admin/galleries?search=${GALLERY_KEY}`);
    const found = (await list.json()).galleries.find((g: Json) => g.key === GALLERY_KEY);
    expect(found).toBeTruthy();
    expect(found.imageCount).toBeGreaterThanOrEqual(1);
    const galleryId = found.id as string;

    const del = await ctx!.delete(`/api/admin/galleries/${galleryId}`);
    expect(del.status()).toBe(200);
    expect(await del.json()).toEqual({ ok: true });

    const pool = getPool();
    const { rows: galleryRows } = await pool.query(`SELECT id FROM galleries WHERE id = $1`, [
      galleryId,
    ]);
    expect(galleryRows).toHaveLength(0);
    const { rows: imageRows } = await pool.query(
      `SELECT id FROM gallery_images WHERE gallery_id = $1`,
      [galleryId]
    );
    expect(imageRows).toHaveLength(0); // cascade FK

    const again = await ctx!.delete(`/api/admin/galleries/${galleryId}`);
    expect(again.status()).toBe(404);

    cascadeTestDone = true;
  });
});
