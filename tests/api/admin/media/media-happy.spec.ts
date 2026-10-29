/**
 * Happy-path de Media Library (SQL real contra NeonDB).
 * Cubre: GET 200 + shape paginado, POST 201 + SELECT fila en uploaded_files,
 * DELETE 200 + fila borrada (blob borrado vía endpoint).
 * Skips ambientales documentados (convención Fase B / O6):
 *  - sin DATABASE_URL → todo el archivo (SQL real);
 *  - servidor no disponible en BASE_URL;
 *  - migración 0005 sin apply (tabla uploaded_files ausente en information_schema);
 *  - POST/DELETE: requieren BLOB_READ_WRITE_TOKEN (sino 503 degradado).
 * @group api
 */
import { test, expect } from "@playwright/test";
import {
  BASE_URL,
  createAdminContext,
  createUser,
  deleteUserByEmail,
  getPool,
} from "../marketing/helpers";

const ADMIN_EMAIL = `admin-media-${Date.now()}@test.local`;
const ADMIN_PASSWORD = "TestPass123!";
const PREFIX = "media-happy-";

const HAS_DB = Boolean(process.env.DATABASE_URL);
const HAS_BLOB = Boolean(process.env.BLOB_READ_WRITE_TOKEN);

let serverProbe: Promise<boolean> | null = null;
function serverUp(): Promise<boolean> {
  if (!serverProbe) {
    serverProbe = fetch(`${BASE_URL}/api/auth/csrf`, { signal: AbortSignal.timeout(2500) })
      .then((res) => res.ok)
      .catch(() => false);
  }
  return serverProbe;
}

test.describe("Admin media — happy-path", () => {
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL (SQL real contra NeonDB)", () => {});
    return;
  }

  let tableReady = false;
  let ctx: Awaited<ReturnType<typeof createAdminContext>> | null = null;

  test.beforeAll(async () => {
    // Verificación de columna post-migración (regla AGENTS.md): el migrador
    // puede reportar éxito sin ejecutar el SQL → skip explícito si falta.
    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'uploaded_files' AND column_name = 'original_name'`
    );
    tableReady = rows.length > 0;
    if (!tableReady) return;

    await createUser({ role: "ADMIN", email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    ctx = await createAdminContext(ADMIN_EMAIL, ADMIN_PASSWORD);
  });

  test.afterAll(async () => {
    await ctx?.dispose();
    if (tableReady) {
      const pool = getPool();
      await pool.query(`DELETE FROM uploaded_files WHERE original_name LIKE $1`, [`${PREFIX}%`]);
    }
    if (HAS_DB) await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
  });

  test("GET 200 {files,total} con paginación", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0005 sin apply (tabla uploaded_files ausente) — ejecutar pnpm run db:migrate");

    const res = await ctx!.get("/api/admin/media?limit=1&offset=0");
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.files)).toBe(true);
    expect(body.files.length).toBeLessThanOrEqual(1);
    expect(typeof body.total).toBe("number");

    // Query inválida → 400 Zod
    const bad = await ctx!.get("/api/admin/media?limit=999");
    expect(bad.status()).toBe(400);
  });

  test("POST 201 + fila en DB + GET la lista", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0005 sin apply (tabla uploaded_files ausente) — ejecutar pnpm run db:migrate");
    test.skip(!HAS_BLOB, "Requiere BLOB_READ_WRITE_TOKEN (sin token el POST responde 503 degradado)");

    const originalName = `${PREFIX}${Date.now()}.png`;
    const res = await ctx!.post("/api/admin/media", {
      multipart: { file: { name: originalName, mimeType: "image/png", buffer: Buffer.from("fake-png-bytes") } },
    });
    expect(res.status()).toBe(201);
    const { file } = await res.json();
    expect(file.originalName).toBe(originalName);
    expect(file.blobUrl).toBeTruthy();

    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT id, original_name, mime_type, size_bytes FROM uploaded_files WHERE id = $1`,
      [file.id]
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].original_name).toBe(originalName);
    expect(rows[0].mime_type).toBe("image/png");

    const list = await ctx!.get(`/api/admin/media?search=${encodeURIComponent(originalName)}`);
    expect(list.status()).toBe(200);
    const listed = await list.json();
    expect(listed.files.some((f: { id: string }) => f.id === file.id)).toBe(true);

    // DELETE 200 + fila borrada (endpoint borra blob → fila)
    const del = await ctx!.delete(`/api/admin/media/${file.id}`);
    expect(del.status()).toBe(200);
    expect(await del.json()).toEqual({ ok: true });

    const { rows: after } = await pool.query(`SELECT id FROM uploaded_files WHERE id = $1`, [file.id]);
    expect(after).toHaveLength(0);

    // DELETE repetido → 404
    const again = await ctx!.delete(`/api/admin/media/${file.id}`);
    expect(again.status()).toBe(404);
  });
});
