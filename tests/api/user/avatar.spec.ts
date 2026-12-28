/**
 * API tests — /api/user/avatar (fix Fase 2.5).
 *
 *  - 401 sin sesión (sin DB);
 *  - 503 con sesión y SIN BLOB_READ_WRITE_TOKEN (degradado, patrón media);
 *  - 400 MIME fuera de allowlist + happy-path SQL real (requieren token →
 *    skipean en entornos sin storage, corren en CI con el secret).
 * @group api
 */
import { test, expect, request as pwRequest, type APIRequestContext } from "@playwright/test";
import {
  BASE_URL,
  createUser,
  deleteUserByEmail,
  getPool,
} from "../admin/marketing/helpers";

const HAS_DB = Boolean(process.env.DATABASE_URL);
const HAS_BLOB = Boolean(process.env.BLOB_READ_WRITE_TOKEN);
const PASSWORD = "TestPass123!";

let serverProbe: Promise<boolean> | null = null;
function serverUp(): Promise<boolean> {
  if (!serverProbe) {
    serverProbe = fetch(`${BASE_URL}/api/auth/csrf`, { signal: AbortSignal.timeout(2500) })
      .then((res) => res.ok)
      .catch(() => false);
  }
  return serverProbe;
}

/** PNG de 1×1 (67 bytes) — válido para el allowlist. */
const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

async function authedContext(email: string): Promise<APIRequestContext> {
  const ctx = await pwRequest.newContext({ baseURL: BASE_URL });
  const csrf = await ctx.get("/api/auth/csrf");
  const { csrfToken } = await csrf.json();
  const res = await ctx.post("/api/auth/callback/credentials", {
    form: { csrfToken, email, password: PASSWORD, redirect: "false" },
    headers: { "x-forwarded-for": `10.71.${Date.now() % 255}.${(Date.now() % 200) + 10}` },
  });
  if (!res.ok() && res.status() !== 302) throw new Error(`signIn falló (${res.status()})`);
  return ctx;
}

test.describe("POST/DELETE /api/user/avatar — guards", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("POST sin sesión → 401", async () => {
    const ctx = await pwRequest.newContext({ baseURL: BASE_URL });
    try {
      const res = await ctx.post("/api/user/avatar", {
        multipart: { file: { name: "x.png", mimeType: "image/png", buffer: PNG_1PX } },
      });
      expect(res.status()).toBe(401);
    } finally {
      await ctx.dispose();
    }
  });

  test("DELETE sin sesión → 401", async () => {
    const ctx = await pwRequest.newContext({ baseURL: BASE_URL });
    try {
      const res = await ctx.delete("/api/user/avatar");
      expect(res.status()).toBe(401);
    } finally {
      await ctx.dispose();
    }
  });

  test("con sesión y sin BLOB_READ_WRITE_TOKEN → 503 (degradado documentado)", async () => {
    test.skip(!HAS_DB, "Requiere DATABASE_URL (crear usuario + sesión)");
    test.skip(HAS_BLOB, "Este entorno SÍ tiene storage — el 503 no aplica");

    const email = `avatar-no-blob-${Date.now()}@test.local`;
    await createUser({ role: "USER", email, password: PASSWORD });
    const ctx = await authedContext(email);
    try {
      const res = await ctx.post("/api/user/avatar", {
        multipart: { file: { name: "x.png", mimeType: "image/png", buffer: PNG_1PX } },
      });
      expect(res.status()).toBe(503);
      expect((await res.json()).error).toContain("BLOB_READ_WRITE_TOKEN");
    } finally {
      await ctx.dispose();
      await deleteUserByEmail(email).catch(() => undefined);
    }
  });
});

test.describe("POST /api/user/avatar — validación y happy-path (requieren storage)", () => {
  test.skip(!HAS_BLOB, "Requiere BLOB_READ_WRITE_TOKEN (upload real a Vercel Blob)");
  test.skip(!HAS_DB, "Requiere DATABASE_URL (SQL real contra NeonDB)");

  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("MIME fuera de allowlist → 400", async () => {
    const email = `avatar-bad-mime-${Date.now()}@test.local`;
    await createUser({ role: "USER", email, password: PASSWORD });
    const ctx = await authedContext(email);
    try {
      const res = await ctx.post("/api/user/avatar", {
        multipart: { file: { name: "x.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg/>") } },
      });
      expect(res.status()).toBe(400);
      expect((await res.json()).error).toContain("Formato no soportado");
    } finally {
      await ctx.dispose();
      await deleteUserByEmail(email).catch(() => undefined);
    }
  });

  test("happy-path: sube PNG → 200 + avatarUrl en DB + DELETE limpia (SQL real)", async () => {
    const email = `avatar-happy-${Date.now()}@test.local`;
    await createUser({ role: "USER", email, password: PASSWORD });
    const ctx = await authedContext(email);
    try {
      const post = await ctx.post("/api/user/avatar", {
        multipart: { file: { name: "foto.png", mimeType: "image/png", buffer: PNG_1PX } },
      });
      expect(post.status()).toBe(200);
      const { avatarUrl } = await post.json();
      expect(avatarUrl).toMatch(/^https?:\/\//);

      const { rows } = await getPool().query(`SELECT id, avatar_url FROM users WHERE email = $1`, [
        email.toLowerCase(),
      ]);
      expect(rows[0].avatar_url).toBe(avatarUrl);

      const del = await ctx.delete("/api/user/avatar");
      expect(del.status()).toBe(200);
      const { rows: after } = await getPool().query(
        `SELECT avatar_url FROM users WHERE id = $1`,
        [rows[0].id]
      );
      expect(after[0].avatar_url).toBeNull();
    } finally {
      await ctx.dispose();
      await deleteUserByEmail(email).catch(() => undefined);
    }
  });
});
