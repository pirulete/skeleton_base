/**
 * Helpers para API tests admin del Marketing CMS.
 * Requiere DATABASE_URL (NeonDB) y un servidor en PLAYWRIGHT_BASE_URL (default localhost:3000).
 * - createUser/deleteUser: SQL real (bcrypt + pg) para crear sesiones con cualquier rol del enum (USER/ADMIN/EDITOR/SUPER_ADMIN).
 * - signIn: flujo NextAuth (csrf + callback credentials) para obtener cookie de sesión.
 * - cleanupMarketing: borra filas de marketing con prefijo de slug (hermético por test).
 */
import { request as pwRequest, type APIRequestContext } from "@playwright/test";
import { Pool } from "pg";
import bcrypt from "bcryptjs";
import { config as loadEnv } from "dotenv";
import * as fs from "fs";
import * as path from "path";

for (const envFile of [".env.local", ".env"]) {
  const p = path.resolve(process.cwd(), envFile);
  if (fs.existsSync(p)) loadEnv({ path: p, override: false });
}

export const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000";

let pool: Pool | null = null;

/**
 * Pool singleton por worker (patrón tests/api/auth/helpers.ts). Crear un Pool
 * por llamada acumula conexiones ociosas en PG (max_connections=100) y agota el
 * pool del server (max=5) → 500s intermitentes en corridas completas.
 */
export function getPool(): Pool {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL no está definida. Los happy-path tests requieren SQL real contra NeonDB.");
  }
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_URL.includes("neon.tech") ? { rejectUnauthorized: false } : false,
    });
  }
  return pool;
}

export async function createUser(opts: { role: "USER" | "ADMIN" | "EDITOR" | "SUPER_ADMIN"; email: string; password: string; status?: "TEMPORARY" | "ACTIVE" }) {
  const pool = getPool();
  const hash = await bcrypt.hash(opts.password, 10);
  await pool.query(
    `INSERT INTO users (id, email, first_name, last_name, password_hash, status, role, email_verified_at, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, 'Test', 'User', $2, $4, $3, now(), now(), now())
     ON CONFLICT (email) DO UPDATE SET role = $3, status = $4, password_hash = $2`,
    [opts.email, hash, opts.role, opts.status ?? "ACTIVE"]
  );
}

export async function deleteUserByEmail(email: string) {
  const pool = getPool();
  await pool.query(`DELETE FROM users WHERE email = $1`, [email]);
}

/** Borra filas de marketing cuyo slug/name tenga el prefijo (por test, hermético). */
export async function cleanupMarketing(prefix: string) {
  const pool = getPool();
  const like = `${prefix}%`;
  await pool.query(
    `DELETE FROM marketing_sections WHERE page_id IN (SELECT id FROM marketing_pages WHERE slug LIKE $1)`,
    [like]
  );
  await pool.query(`DELETE FROM marketing_pages WHERE slug LIKE $1`, [like]);
  await pool.query(`DELETE FROM marketing_posts WHERE slug LIKE $1`, [like]);
  await pool.query(`DELETE FROM marketing_products WHERE slug LIKE $1`, [like]);
  await pool.query(`DELETE FROM marketing_categories WHERE slug LIKE $1`, [like]);
}

/** Autentica un context de Playwright contra Auth.js (flujo csrf + callback credentials). */
export async function signIn(ctx: APIRequestContext, email: string, password: string) {
  const csrfRes = await ctx.get("/api/auth/csrf");
  if (!csrfRes.ok()) throw new Error(`No se pudo obtener CSRF (${csrfRes.status()})`);
  const { csrfToken } = await csrfRes.json();
  const res = await ctx.post("/api/auth/callback/credentials", {
    form: { csrfToken, email, password, redirect: "false" },
    // Fix Fase 0.2: el callback tiene rate-limit propio por IP (bucket
    // `credentials`, 10/h). Sin IP única, TODOS los sign-in de la suite
    // compartirían el bucket `unknown` y reventarían con 429 a la 11ª sesión.
    // (Playwright no acepta extraHTTPHeaders por request → `headers`.)
    headers: { "x-forwarded-for": signInIp() },
  });
  if (!res.ok() && res.status() !== 302) {
    throw new Error(`Sign-in falló (${res.status()}) para ${email}`);
  }
}

let signInCounter = 0;
/** IP única por sign-in (bucket de rate limit del callback, ver signIn). */
function signInIp(): string {
  signInCounter += 1;
  const t = Date.now();
  return `10.99.${(t >> 8) % 255}.${signInCounter % 255}`;
}

/** Crea un context autenticado como el usuario indicado. */
export async function createAuthedContext(email: string, password: string): Promise<APIRequestContext> {
  const ctx = await pwRequest.newContext({ baseURL: BASE_URL });
  await signIn(ctx, email, password);
  return ctx;
}

export async function createAdminContext(email: string, password: string): Promise<APIRequestContext> {
  const ctx = await createAuthedContext(email, password);
  const session = await ctx.get("/api/auth/session");
  if (!session.ok()) throw new Error("Sesión no válida");
  return ctx;
}

export async function uuid(): Promise<string> {
  const pool = getPool();
  const { rows } = await pool.query("SELECT gen_random_uuid() AS id");
  return rows[0].id as string;
}

let serverProbe: Promise<boolean> | null = null;

/** Probe memoizado del servidor en BASE_URL (skip ambiental cuando responde false). */
export function serverUp(): Promise<boolean> {
  if (!serverProbe) {
    serverProbe = fetch(`${BASE_URL}/api/auth/csrf`, { signal: AbortSignal.timeout(2500) })
      .then((res) => res.ok)
      .catch(() => false);
  }
  return serverProbe;
}

/** True si la migración 0006 está apply (contact_messages existe con columna status). */
export async function contactTableReady(): Promise<boolean> {
  try {
    const { rows } = await getPool().query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'contact_messages' AND column_name = 'status'`
    );
    return rows.length > 0;
  } catch {
    return false;
  }
}

/** True si la migración 0008 está apply (marketing_section_drafts existe). */
export async function draftsTableReady(): Promise<boolean> {
  try {
    const { rows } = await getPool().query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'marketing_section_drafts' AND column_name = 'page_id'`
    );
    return rows.length > 0;
  } catch {
    return false;
  }
}

/** True si la migración 0010 está apply (public.tenants existe con columna status). */
export async function tenantsTableReady(): Promise<boolean> {
  try {
    const { rows } = await getPool().query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'tenants' AND column_name = 'status'`
    );
    return rows.length > 0;
  } catch {
    return false;
  }
}
