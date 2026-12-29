/**
 * Unit — cookie firmada `tenant_slug` (Fase Q) + retrocompat D3.
 * Cubre: create/parse roundtrip, firma tampeada ⇒ null, sanitización del slug,
 * rotación de secret, atributos de la cookie y que `resolveTenantSlug` sigue
 * devolviendo `null` sin cookie (y que la cookie cruda pre-firma es inerte).
 * @jest-environment node
 */
jest.mock("@/lib/db", () => ({ db: { transaction: jest.fn() } }));
jest.mock("@/lib/db/queries/tenant-queries", () => ({ findTenantBySlug: jest.fn() }));

import {
  TENANT_COOKIE,
  TENANT_COOKIE_MAX_AGE,
  createTenantCookieValue,
  parseTenantCookieValue,
  tenantCookieOptions,
} from "@/lib/tenant/cookie";
import { resolveTenantSlug } from "@/lib/db/tenant";

const ORIGINAL_SECRET = process.env.NEXTAUTH_SECRET;
const ENV_KEYS = [
  "TENANT_ALLOW_HEADER",
  "TENANT_DEFAULT_SLUG",
  "NEXT_PUBLIC_TENANT_BASE_DOMAIN",
] as const;

function req(headers: Record<string, string>): Request {
  return new Request("http://localhost/", { headers });
}

beforeEach(() => {
  process.env.NEXTAUTH_SECRET = "test-secret-tenant-cookie";
  for (const key of ENV_KEYS) delete process.env[key];
});

afterEach(() => {
  if (ORIGINAL_SECRET === undefined) delete process.env.NEXTAUTH_SECRET;
  else process.env.NEXTAUTH_SECRET = ORIGINAL_SECRET;
  for (const key of ENV_KEYS) delete process.env[key];
});

describe("contrato de nombre (cero cambio desde Fase P)", () => {
  it("TENANT_COOKIE === 'tenant_slug' (el mismo que lee resolveTenantSlug)", () => {
    expect(TENANT_COOKIE).toBe("tenant_slug");
  });
});

describe("createTenantCookieValue / parseTenantCookieValue (roundtrip)", () => {
  it("roundtrip de slugs válidos", () => {
    for (const slug of ["acme", "a_b2", "x".repeat(100)]) {
      expect(parseTenantCookieValue(createTenantCookieValue(slug))).toBe(slug);
    }
  });

  it("firma tampeada ⇒ null (fail-closed)", () => {
    const value = createTenantCookieValue("acme");
    const sep = value.lastIndexOf(".");
    const payload = value.slice(0, sep);
    const sig = value.slice(sep + 1);
    const flipped = sig[0] === "a" ? "b" : "a";
    expect(parseTenantCookieValue(`${payload}.${flipped}${sig.slice(1)}`)).toBeNull();
  });

  it("payload alterado ⇒ null (la firma cubre el slug)", () => {
    const value = createTenantCookieValue("acme");
    const sig = value.slice(value.lastIndexOf(".") + 1);
    expect(parseTenantCookieValue(`evil.${sig}`)).toBeNull();
    expect(parseTenantCookieValue(`acme2.${sig}`)).toBeNull();
  });

  it("sin separador, vacío o sin punto ⇒ null", () => {
    expect(parseTenantCookieValue(null)).toBeNull();
    expect(parseTenantCookieValue(undefined)).toBeNull();
    expect(parseTenantCookieValue("")).toBeNull();
    expect(parseTenantCookieValue("acme")).toBeNull(); // sin firma
    expect(parseTenantCookieValue("acme.")).toBeNull(); // firma vacía
    expect(parseTenantCookieValue("acme.0")).toBeNull(); // firma de longitud distinta
  });

  it("slug no sanitizable ⇒ null aunque la firma sea válida", () => {
    for (const bad of ["Acme", "a", "acme-1", "acme.1", 'acme"; DROP TABLE users;--']) {
      expect(parseTenantCookieValue(createTenantCookieValue(bad))).toBeNull();
    }
  });

  it("rotar NEXTAUTH_SECRET invalida la cookie previa (degradación segura)", () => {
    const value = createTenantCookieValue("acme");
    process.env.NEXTAUTH_SECRET = "otro-secret";
    expect(parseTenantCookieValue(value)).toBeNull();
  });
});

describe("tenantCookieOptions", () => {
  it("httpOnly + lax + path / + maxAge 30d", () => {
    const opts = tenantCookieOptions();
    expect(opts.httpOnly).toBe(true);
    expect(opts.sameSite).toBe("lax");
    expect(opts.path).toBe("/");
    expect(opts.maxAge).toBe(TENANT_COOKIE_MAX_AGE);
    expect(TENANT_COOKIE_MAX_AGE).toBe(30 * 24 * 60 * 60);
  });

  it("secure solo en producción", () => {
    // NODE_ENV es readonly en los tipos → cast para simular producción.
    const env = process.env as Record<string, string | undefined>;
    const before = env.NODE_ENV;
    expect(tenantCookieOptions().secure).toBe(false); // jest = test
    env.NODE_ENV = "production";
    expect(tenantCookieOptions().secure).toBe(true);
    if (before === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = before;
  });
});

describe("resolveTenantSlug — cookie firmada (Fase Q) + retrocompat D3", () => {
  it("sin cookie ⇒ null (single-tenant byte-igual D3)", async () => {
    expect(await resolveTenantSlug(req({ host: "example.com" }))).toBeNull();
  });

  it("cookie cruda pre-firma (formato Fase P) ⇒ inerte: null y baja al env", async () => {
    const raw = req({ host: "example.com", cookie: "tenant_slug=acme" });
    expect(await resolveTenantSlug(raw)).toBeNull();
    process.env.TENANT_DEFAULT_SLUG = "envslug";
    expect(await resolveTenantSlug(raw)).toBe("envslug");
  });

  it("cookie firmada ⇒ devuelve el slug (gana sobre el env)", async () => {
    process.env.TENANT_DEFAULT_SLUG = "envslug";
    const signed = createTenantCookieValue("acme");
    expect(await resolveTenantSlug(req({ host: "example.com", cookie: `tenant_slug=${signed}` }))).toBe("acme");
  });

  it("cookie firmada con secret distinto ⇒ null (no se salta al slug)", async () => {
    const value = createTenantCookieValue("acme");
    process.env.NEXTAUTH_SECRET = "otro-secret";
    expect(await resolveTenantSlug(req({ host: "example.com", cookie: `tenant_slug=${value}` }))).toBeNull();
  });

  it("la precedencia de niveles superiores no cambia (header gated OFF > subdominio > cookie)", async () => {
    process.env.NEXT_PUBLIC_TENANT_BASE_DOMAIN = "example.com";
    const signed = createTenantCookieValue("cookieslug");
    // subdominio gana sobre la cookie
    expect(
      await resolveTenantSlug(req({ host: "sub.example.com", cookie: `tenant_slug=${signed}` }))
    ).toBe("sub");
    // header sigue gated off por defecto
    expect(
      await resolveTenantSlug(
        req({ host: "example.com", cookie: `tenant_slug=${signed}`, "x-tenant-slug": "headerslug" })
      )
    ).toBe("cookieslug");
  });
});
