/**
 * Dedup forense de Media Library (Fase Q — AC2, SQL real contra NeonDB).
 * Cubre: doble POST con el mismo buffer → 1er 201 / 2º 409 con existingFile.id
 * igual y 1 sola fila en uploaded_files con ese sha256.
 * Guards 401/403 viven en guard.spec.ts (mismo endpoint) — aquí solo el dedup.
 * Skips ambientales: sin DATABASE_URL / servidor / BLOB token / migración 0011.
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

const ADMIN_EMAIL = `admin-media-dedup-${Date.now()}@test.local`;
const ADMIN_PASSWORD = "TestPass123!";
const PREFIX = "media-dedup-";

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

test.describe("Admin media — dedup forense 409 (Fase Q)", () => {
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL (SQL real contra NeonDB)", () => {});
    return;
  }

  let forensicsReady = false;
  let ctx: Awaited<ReturnType<typeof createAdminContext>> | null = null;

  test.beforeAll(async () => {
    // Verificación post-migración (regla AGENTS.md): 0011 crea sha256 — si no
    // está apply, el dedup no existe a nivel índice y el SELECT fallaría.
    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'uploaded_files' AND column_name = 'sha256'`
    );
    forensicsReady = rows.length > 0;
    if (!forensicsReady) return;

    await createUser({ role: "ADMIN", email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    ctx = await createAdminContext(ADMIN_EMAIL, ADMIN_PASSWORD);
  });

  test.afterAll(async () => {
    await ctx?.dispose();
    if (forensicsReady) {
      const pool = getPool();
      await pool.query(`DELETE FROM uploaded_files WHERE original_name LIKE $1`, [`${PREFIX}%`]);
    }
    if (HAS_DB) await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
  });

  test("mismo buffer dos veces → 201 + 409 con existingFile y 1 sola fila en DB", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!forensicsReady, "Migración 0011 sin apply (columna sha256 ausente) — ejecutar pnpm run db:migrate");
    test.skip(!HAS_BLOB, "Requiere BLOB_READ_WRITE_TOKEN (sin token el POST responde 503 degradado)");

    const originalName = `${PREFIX}${Date.now()}.png`;
    const buffer = Buffer.from("dedup-forense-mismo-binario");

    // 1er POST → 201 (contenido nuevo)
    const first = await ctx!.post("/api/admin/media", {
      multipart: { file: { name: originalName, mimeType: "image/png", buffer } },
    });
    expect(first.status()).toBe(201);
    const { file: created } = await first.json();
    expect(created.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(created.provenance).toBe("UNVERIFIED"); // PNG sin EXIF

    // 2º POST (mismo binario, nombre distinto) → 409 pre-check ANTES del blob
    const second = await ctx!.post("/api/admin/media", {
      multipart: { file: { name: `otro-${originalName}`, mimeType: "image/png", buffer } },
    });
    expect(second.status()).toBe(409);
    const dup = await second.json();
    expect(dup.error).toBe("DUPLICATE");
    expect(dup.existingFile.id).toBe(created.id);
    expect(dup.existingFile.originalName).toBe(originalName);
    expect(dup.existingFile.blobUrl).toBeTruthy();

    // Aserción SQL: 1 sola fila con ese sha256 (el 2º POST no insertó)
    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT id FROM uploaded_files WHERE sha256 = $1 AND original_name LIKE $2`,
      [created.sha256, `${PREFIX}%`]
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(created.id);

    // Limpieza: DELETE real (borra blob → fila)
    const del = await ctx!.delete(`/api/admin/media/${created.id}`);
    expect(del.status()).toBe(200);
  });
});
