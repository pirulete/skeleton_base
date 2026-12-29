/**
 * Helpers para API tests de auth (signin).
 * Patrón: tests/api/admin/marketing/helpers.ts (dotenv + Pool + probe de servidor).
 * - insertUser usa SOLO columnas base (sin avatar_url/terms): seguro si la
 *   migración 0001 no está aplicada localmente.
 * - uniqueIp aísla el bucket de rate limit (10 req/IP/ventana en signin).
 */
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
export const HAS_DB = Boolean(process.env.DATABASE_URL);

let pool: Pool | null = null;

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

let serverProbe: Promise<boolean> | null = null;

/** Verifica (una sola vez) que haya un servidor disponible en BASE_URL. */
export function serverUp(): Promise<boolean> {
  if (!serverProbe) {
    serverProbe = fetch(`${BASE_URL}/api/auth/csrf`, { signal: AbortSignal.timeout(2500) })
      .then((res) => res.ok)
      .catch(() => false);
  }
  return serverProbe;
}

let ipCounter = 0;

/** IP única por request para aislar el bucket de rate limit por test. */
export function uniqueIp(): string {
  ipCounter += 1;
  const t = Date.now();
  return `10.${(t >> 8) % 255}.${t % 255}.${ipCounter}`;
}

/** Inserta usuario ACTIVE con columnas base y retorna su id. */
export async function insertUser(opts: {
  email: string;
  password: string;
  status?: "TEMPORARY" | "ACTIVE";
}): Promise<string> {
  const hash = await bcrypt.hash(opts.password, 10);
  const { rows } = await getPool().query<{ id: string }>(
    `INSERT INTO users (id, email, first_name, last_name, password_hash, status)
     VALUES (gen_random_uuid(), $1, 'Test', 'User', $2, $3)
     RETURNING id`,
    [opts.email.toLowerCase(), hash, opts.status ?? "ACTIVE"]
  );
  return rows[0].id;
}

/** Limpieza hermética: usuario + filas LOGIN en audit_logs generadas por el test. */
export async function cleanupTestUser(email: string, userId?: string) {
  const db = getPool();
  await db.query(`DELETE FROM users WHERE email = $1`, [email.toLowerCase()]);
  await db.query(
    `DELETE FROM audit_logs WHERE action_type = 'LOGIN' AND entity_id IN ($1, $2)`,
    [userId ?? "", email.toLowerCase()]
  );
}

/**
 * Inserta un OTP de email_verifications directamente en DB (SQL real).
 * Lo usan los tests de reset-password: el flujo legítimo lo crea el server
 * vía /api/auth/forgot-password, pero el test de happy-path necesita un
 * código conocido sin depender del envío de email.
 *
 * `expires_at` se envía como **texto UTC** ("YYYY-MM-DD HH:MM:SS"): la
 * columna es `timestamp` (sin tz) y el driver de pg envía los `Date` con
 * offset local → PG descarta el offset y guarda la hora LOCAL (−3h en
 * America/Santiago) → un TTL de 1h quedaría expirado al leerlo. Drizzle
 * escribe UTC (por eso producción no tiene este sesgo); el Pool crudo con
 * Date sí lo tiene, por eso se serializa a mano.
 * Devuelve el código de 6 dígitos insertado.
 */
export async function insertVerificationCode(
  email: string,
  opts: { code?: string; ttlMs?: number } = {}
): Promise<string> {
  const code = opts.code ?? String(Math.floor(100000 + Math.random() * 900000));
  const expiresAtUtc = new Date(Date.now() + (opts.ttlMs ?? 60 * 60 * 1000))
    .toISOString()
    .slice(0, 19)
    .replace("T", " ");
  // email es UNIQUE en email_verifications → upsert para no chocar con un OTP
  // previo del mismo email (ventana de test reutilizada).
  await getPool().query(
    `INSERT INTO email_verifications (email, code, expires_at)
     VALUES ($1, $2, $3)
     ON CONFLICT (email) DO UPDATE SET code = EXCLUDED.code, expires_at = EXCLUDED.expires_at`,
    [email.toLowerCase(), code, expiresAtUtc]
  );
  return code;
}

/** Borra los OTP de un email (limpieza post-test). */
export async function cleanupVerifications(email: string): Promise<void> {
  await getPool()
    .query(`DELETE FROM email_verifications WHERE email = $1`, [email.toLowerCase()])
    .catch(() => undefined);
}
