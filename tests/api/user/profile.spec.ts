/**
 * API tests — /api/user/profile (punto 2 de la hoja de ruta 2026-12-28).
 *
 *  - 401 sin sesión (sin DB);
 *  - happy-path SQL real: ACTIVE edita nombre/teléfono → 200 + DB + GET lo refleja;
 *  - 400 con nameSchema (nombre con números);
 *  - TEMPORARY también puede editar (contrato alineado en protected-routes.ts:
 *    el route solo usa guardUser) → 200.
 * Skips ambientales documentados (convención del repo).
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

async function authedContext(email: string, ipSeed: number): Promise<APIRequestContext> {
  const ctx = await pwRequest.newContext({
    baseURL: BASE_URL,
    extraHTTPHeaders: { "x-forwarded-for": `10.94.${ipSeed % 255}.${(ipSeed % 200) + 10}` },
  });
  const csrf = await ctx.get("/api/auth/csrf");
  const { csrfToken } = await csrf.json();
  const res = await ctx.post("/api/auth/callback/credentials", {
    form: { csrfToken, email, password: PASSWORD, redirect: "false" },
  });
  if (!res.ok() && res.status() !== 302) throw new Error(`signIn falló (${res.status()})`);
  return ctx;
}

test.describe("PUT/GET /api/user/profile — guards", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("PUT sin sesión → 401", async () => {
    const ctx = await pwRequest.newContext({ baseURL: BASE_URL });
    try {
      const res = await ctx.put("/api/user/profile", {
        data: { firstName: "Hacker" },
      });
      expect(res.status()).toBe(401);
    } finally {
      await ctx.dispose();
    }
  });

  test("GET sin sesión → 401", async () => {
    const ctx = await pwRequest.newContext({ baseURL: BASE_URL });
    try {
      expect((await ctx.get("/api/user/profile")).status()).toBe(401);
    } finally {
      await ctx.dispose();
    }
  });
});

test.describe("PUT /api/user/profile — happy-path (SQL real)", () => {
  test.skip(!HAS_DB, "Requiere DATABASE_URL (SQL real contra NeonDB)");

  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("ACTIVE edita nombre y teléfono → 200 + DB + GET lo refleja", async () => {
    const email = `profile-happy-${Date.now()}@test.local`;
    await createUser({ role: "USER", email, password: PASSWORD });
    const ctx = await authedContext(email, Date.now() % 1000);
    try {
      const put = await ctx.put("/api/user/profile", {
        data: { firstName: "Perfil", lastName: "Editado", phone: "+56911112222" },
      });
      expect(put.status()).toBe(200);
      expect((await put.json()).success).toBe(true);

      const { rows } = await getPool().query(
        `SELECT first_name, last_name, phone FROM users WHERE email = $1`,
        [email.toLowerCase()]
      );
      expect(rows[0].first_name).toBe("Perfil");
      expect(rows[0].last_name).toBe("Editado");
      expect(rows[0].phone).toBe("+56911112222");

      const get = await ctx.get("/api/user/profile");
      expect(get.status()).toBe(200);
      const body = await get.json();
      expect(body.user.firstName).toBe("Perfil");
      // El email no cambia jamás (inmutable por diseño).
      expect(body.user.email).toBe(email.toLowerCase());
    } finally {
      await ctx.dispose();
      await deleteUserByEmail(email).catch(() => undefined);
    }
  });

  test("400 con nombre inválido (nameSchema: solo letras)", async () => {
    const email = `profile-bad-${Date.now()}@test.local`;
    await createUser({ role: "USER", email, password: PASSWORD });
    const ctx = await authedContext(email, (Date.now() % 1000) + 1);
    try {
      const res = await ctx.put("/api/user/profile", { data: { firstName: "Ana123" } });
      expect(res.status()).toBe(400);
      expect((await res.json()).error).toBe("Datos inválidos");
    } finally {
      await ctx.dispose();
      await deleteUserByEmail(email).catch(() => undefined);
    }
  });

  test("TEMPORARY puede editar su perfil (contrato: guardUser, no validatePasswordChange)", async () => {
    const email = `profile-temp-${Date.now()}@test.local`;
    await createUser({ role: "USER", email, password: PASSWORD, status: "TEMPORARY" });
    const ctx = await authedContext(email, (Date.now() % 1000) + 2);
    try {
      const res = await ctx.put("/api/user/profile", { data: { firstName: "Temporal" } });
      expect(res.status()).toBe(200);
      const { rows } = await getPool().query(
        `SELECT first_name FROM users WHERE email = $1`,
        [email.toLowerCase()]
      );
      expect(rows[0].first_name).toBe("Temporal");
    } finally {
      await ctx.dispose();
      await deleteUserByEmail(email).catch(() => undefined);
    }
  });
});
