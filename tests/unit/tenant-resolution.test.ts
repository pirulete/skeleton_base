/**
 * Tests puros de lib/db/tenant.ts (Fase P — AC-1 + AC-7, technical-design §6).
 * Cubre: precedencia header(gated) → subdominio → cookie firmada (Fase Q) →
 * env → null, kill-switch TENANT_ALLOW_HEADER default OFF, extractSubdomain
 * solo contra el dominio base configurado, sanitize anti path-injection,
 * assertTenantExists (404 sin fila, sin caché) y withTenant/withPublic
 * SET LOCAL-only. El detalle de la firma vive en tests/unit/tenant-cookie.test.ts.
 * @jest-environment node
 */
jest.mock("@/lib/db", () => ({ db: { transaction: jest.fn() } }));
jest.mock("@/lib/db/queries/tenant-queries", () => ({ findTenantBySlug: jest.fn() }));

import { db } from "@/lib/db";
import { findTenantBySlug } from "@/lib/db/queries/tenant-queries";
import { createTenantCookieValue } from "@/lib/tenant/cookie";
import {
  resolveTenantSlug,
  sanitizeTenantSlug,
  extractSubdomain,
  parseCookie,
  withTenant,
  withPublic,
  assertTenantExists,
  TenantNotFoundError,
} from "@/lib/db/tenant";

const TENANT_ENV_KEYS = [
  "TENANT_ALLOW_HEADER",
  "TENANT_DEFAULT_SLUG",
  "NEXT_PUBLIC_TENANT_BASE_DOMAIN",
] as const;

const transaction = db.transaction as unknown as jest.Mock;
const findFirst = findTenantBySlug as unknown as jest.Mock;

/** Reconstruye el string SQL de un argumento de tx.execute (drizzle SQL → chunks). */
function flattenSql(x: unknown): string {
  if (typeof x === "string") return x;
  if (Array.isArray(x)) return x.map(flattenSql).join("");
  if (x && typeof x === "object") {
    const o = x as { value?: unknown; queryChunks?: unknown };
    if (Array.isArray(o.value)) return o.value.map(String).join("");
    if (o.queryChunks) return flattenSql(o.queryChunks);
  }
  return "";
}

function req(headers: Record<string, string>): Request {
  return new Request("http://localhost/", { headers });
}

beforeEach(() => {
  jest.clearAllMocks();
  for (const key of TENANT_ENV_KEYS) delete process.env[key];
  transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
    fn({ execute: jest.fn(async () => undefined) })
  );
  findFirst.mockResolvedValue(null);
});

afterEach(() => {
  for (const key of TENANT_ENV_KEYS) delete process.env[key];
});

describe("sanitizeTenantSlug (AC-1 / AC-7 — anti path-injection)", () => {
  it("acepta slugs válidos", () => {
    expect(sanitizeTenantSlug("acme")).toBe("acme");
    expect(sanitizeTenantSlug("a_b2")).toBe("a_b2");
    expect(sanitizeTenantSlug("a".repeat(100))).toHaveLength(100);
  });

  it("rechaza todo lo no-sanitizable", () => {
    expect(sanitizeTenantSlug("Acme")).toBeNull(); // mayúsculas
    expect(sanitizeTenantSlug("a")).toBeNull(); // < 2 chars
    expect(sanitizeTenantSlug("a".repeat(101))).toBeNull(); // > 100
    expect(sanitizeTenantSlug("acme-1")).toBeNull(); // guion
    expect(sanitizeTenantSlug("acme.1")).toBeNull(); // punto (path traversal)
    expect(sanitizeTenantSlug('acme"; DROP TABLE users;--')).toBeNull(); // inyección
    expect(sanitizeTenantSlug("")).toBeNull();
    expect(sanitizeTenantSlug(null)).toBeNull();
    expect(sanitizeTenantSlug(undefined)).toBeNull();
  });
});

describe("extractSubdomain (AC-1 — solo dominio base configurado)", () => {
  it("acepta <slug>.localhost[:puerto] sin necesitar env", () => {
    expect(extractSubdomain("acme.localhost")).toBe("acme");
    expect(extractSubdomain("acme.localhost:3000")).toBe("acme");
    expect(extractSubdomain("ACME.localhost")).toBe("acme");
  });

  it("acepta <slug>.<NEXT_PUBLIC_TENANT_BASE_DOMAIN>", () => {
    process.env.NEXT_PUBLIC_TENANT_BASE_DOMAIN = "example.com";
    expect(extractSubdomain("acme.example.com")).toBe("acme");
    expect(extractSubdomain("acme.example.com:443")).toBe("acme");
    expect(extractSubdomain("acme.Example.com")).toBe("acme");
  });

  it("rechaza host arbitrario (sin sufijo) o sin base configurada", () => {
    expect(extractSubdomain("evil.com")).toBeNull();
    expect(extractSubdomain("localhost")).toBeNull();
    expect(extractSubdomain("acme.other.com")).toBeNull(); // base distinta
    // sin NEXT_PUBLIC_TENANT_BASE_DOMAIN ⇒ solo .localhost
    expect(extractSubdomain("acme.example.com")).toBeNull();
  });

  it("rechaza puntos extra y devolviendo solo slug saneado", () => {
    process.env.NEXT_PUBLIC_TENANT_BASE_DOMAIN = "example.com";
    expect(extractSubdomain("a.b.example.com")).toBeNull(); // label doble
    expect(extractSubdomain("ac me.example.com")).toBeNull(); // espacio ⇒ sanitize null
  });
});

describe("parseCookie (AC-1)", () => {
  it("extrae el valor correcto del header cookie", () => {
    expect(parseCookie("tenant_slug=acme; other=x", "tenant_slug")).toBe("acme");
    expect(parseCookie("other=x; tenant_slug = acme ", "tenant_slug")).toBe("acme");
  });

  it("retorna null sin cookie, sin nombre o con valor vacío", () => {
    expect(parseCookie(null, "tenant_slug")).toBeNull();
    expect(parseCookie("other=x", "tenant_slug")).toBeNull();
    expect(parseCookie("tenant_slug=", "tenant_slug")).toBeNull();
    expect(parseCookie("malformed", "tenant_slug")).toBeNull();
  });
});

describe("resolveTenantSlug (AC-1 — precedencia + kill-switch)", () => {
  it("sin ninguna fuente ⇒ null (single-tenant, byte-igual D3)", async () => {
    expect(await resolveTenantSlug(req({ host: "example.com" }))).toBeNull();
  });

  it("kill-switch OFF (default) ⇒ header ignorado aunque venga presente", async () => {
    expect(await resolveTenantSlug(req({ host: "example.com", "x-tenant-slug": "acme" }))).toBeNull();
    process.env.TENANT_ALLOW_HEADER = "0";
    expect(await resolveTenantSlug(req({ host: "example.com", "x-tenant-slug": "acme" }))).toBeNull();
    process.env.TENANT_ALLOW_HEADER = "TRUE"; // solo {1,true} exacto — misconfig ⇒ off (fail-closed)
    expect(await resolveTenantSlug(req({ host: "example.com", "x-tenant-slug": "acme" }))).toBeNull();
  });

  it("kill-switch ON ({1,true}) ⇒ header gana sobre todo lo demás", async () => {
    process.env.TENANT_ALLOW_HEADER = "1";
    process.env.TENANT_DEFAULT_SLUG = "envslug";
    const r = req({
      host: "sub.localhost",
      cookie: `tenant_slug=${createTenantCookieValue("cookieslug")}`,
      "x-tenant-slug": "headerslug",
    });
    expect(await resolveTenantSlug(r)).toBe("headerslug");
    process.env.TENANT_ALLOW_HEADER = "true";
    expect(await resolveTenantSlug(r)).toBe("headerslug");
  });

  it("header malformado ⇒ se ignora y baja al siguiente (nunca slug sin sanitizar)", async () => {
    process.env.TENANT_ALLOW_HEADER = "1";
    const r = req({
      host: "example.com",
      cookie: 'tenant_slug=bad"; DROP TABLE users;',
    });
    expect(await resolveTenantSlug(r)).toBeNull(); // cookie también malformada
    process.env.TENANT_DEFAULT_SLUG = "acme";
    expect(await resolveTenantSlug(r)).toBe("acme"); // cae al env
  });

  it("precedencia: subdominio > cookie > env (header off; la cookie debe estar firmada)", async () => {
    process.env.NEXT_PUBLIC_TENANT_BASE_DOMAIN = "example.com";
    process.env.TENANT_DEFAULT_SLUG = "envslug";
    const signed = createTenantCookieValue("cookieslug");
    expect(await resolveTenantSlug(req({ host: "sub.example.com", cookie: `tenant_slug=${signed}` }))).toBe("sub");
    expect(await resolveTenantSlug(req({ host: "example.com", cookie: `tenant_slug=${signed}` }))).toBe("cookieslug");
    // Cookie cruda (sin firma) ⇒ inerte: se ignora y se baja al env (Fase Q).
    expect(await resolveTenantSlug(req({ host: "example.com", cookie: "tenant_slug=cookieslug" }))).toBe("envslug");
    expect(await resolveTenantSlug(req({ host: "example.com" }))).toBe("envslug");
  });

  it("env vacío o malformado ⇒ null", async () => {
    process.env.TENANT_DEFAULT_SLUG = "";
    expect(await resolveTenantSlug(req({ host: "example.com" }))).toBeNull();
    process.env.TENANT_DEFAULT_SLUG = "Bad Slug";
    expect(await resolveTenantSlug(req({ host: "example.com" }))).toBeNull();
  });
});

describe("assertTenantExists (AC-7 — 404 sin fila)", () => {
  it("sin fila en public.tenants ⇒ TenantNotFoundError status 404", async () => {
    findFirst.mockResolvedValue(undefined);
    const err = await assertTenantExists("acme").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TenantNotFoundError);
    expect((err as TenantNotFoundError).status).toBe(404);
  });

  it("con fila ⇒ resuelve sin error", async () => {
    findFirst.mockResolvedValue({ id: "t1", slug: "acme", status: "ACTIVE" });
    await expect(assertTenantExists("acme")).resolves.toBeUndefined();
    expect(findFirst).toHaveBeenCalledTimes(1);
  });

  it("sin caché: slug distinto ⇒ query distinta (YAGNI P — ver informe ponytail)", async () => {
    findFirst.mockResolvedValue({ id: "t1", slug: "acme" });
    await assertTenantExists("acme");
    await assertTenantExists("acme");
    expect(findFirst).toHaveBeenCalledTimes(2);
  });
});

describe("withTenant / withPublic (AC-7 — SET LOCAL-only, sin SQL con slug malformado)", () => {
  it("slug malformado ⇒ lanza ANTES de tocar el pool (nunca ejecuta SQL)", async () => {
    await expect(withTenant('acme"; DROP TABLE users;', async () => "nunca")).rejects.toThrow("slug inválido");
    await expect(withTenant("", async () => "nunca")).rejects.toThrow("slug inválido");
    expect(transaction).not.toHaveBeenCalled();
  });

  it("slug válido ⇒ SET LOCAL search_path TO <slug>, public dentro de la transacción", async () => {
    const tx = { execute: jest.fn(async (_stmt: unknown) => undefined) };
    transaction.mockImplementation(async (fn: (t: unknown) => Promise<unknown>) => fn(tx));

    expect(await withTenant("acme", async () => "ok")).toBe("ok");
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(tx.execute).toHaveBeenCalledTimes(1);
    expect(flattenSql(tx.execute.mock.calls[0][0])).toBe("SET LOCAL search_path TO acme, public");
  });

  it("withPublic ⇒ SET LOCAL search_path TO public", async () => {
    const tx = { execute: jest.fn(async (_stmt: unknown) => undefined) };
    transaction.mockImplementation(async (fn: (t: unknown) => Promise<unknown>) => fn(tx));

    await withPublic(async () => undefined);
    expect(flattenSql(tx.execute.mock.calls[0][0])).toBe("SET LOCAL search_path TO public");
  });
});
