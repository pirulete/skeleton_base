/**
 * Unit: reglas del proxy i18n (Fase K — AC7).
 * `resolveProxyRewrite` es puro; además se ejercita `proxy()` real para
 * probar el rewrite y la SOBRESCRITURA del header spoof `x-locale` (§2.1).
 */
import { NextRequest } from "next/server";

import { proxy } from "@/proxy";
import { resolveProxyRewrite } from "@/lib/i18n/paths";
import { X_LOCALE_HEADER } from "@/lib/i18n/config";

describe("resolveProxyRewrite", () => {
  it("/en y /en/ → home", () => {
    expect(resolveProxyRewrite("/en")).toEqual({ target: "/", locale: "en" });
    expect(resolveProxyRewrite("/en/")).toEqual({ target: "/", locale: "en" });
  });

  it("preserva el resto del path y el search", () => {
    expect(resolveProxyRewrite("/en/nosotros", "?x=1")).toEqual({
      target: "/nosotros?x=1",
      locale: "en",
    });
    expect(resolveProxyRewrite("/en/blog/mi-post")).toEqual({
      target: "/blog/mi-post",
      locale: "en",
    });
  });

  it("/preview/* siempre locale 'es' (D8)", () => {
    expect(resolveProxyRewrite("/en/preview/abc")).toEqual({
      target: "/preview/abc",
      locale: "es",
    });
    expect(resolveProxyRewrite("/en/preview")).toEqual({
      target: "/preview",
      locale: "es",
    });
  });

  it("paths fuera de /en exacto → null (defensa del matcher)", () => {
    expect(resolveProxyRewrite("/")).toBeNull();
    expect(resolveProxyRewrite("/nosotros")).toBeNull();
    expect(resolveProxyRewrite("/en-mexico")).toBeNull();
    expect(resolveProxyRewrite("/enfoo")).toBeNull();
    expect(resolveProxyRewrite("/api/en")).toBeNull();
    expect(resolveProxyRewrite("/admin/en")).toBeNull();
  });
});

describe("proxy()", () => {
  const makeRequest = (url: string, headers: Record<string, string> = {}) =>
    new NextRequest(url, { headers });

  it("reescribe /en/* a la ruta ES preservando search", () => {
    const response = proxy(makeRequest("https://example.com/en/nosotros?x=1"));
    expect(response.headers.get("x-middleware-rewrite")).toBe(
      "https://example.com/nosotros?x=1",
    );
  });

  it("setea x-locale: en en el request reescrito (aunque el cliente spoomee)", () => {
    // El cliente manda x-locale: es a mano en una ruta /en → el proxy lo
    // SOBRESCRIBE con el locale resuelto del rewrite (§2.1).
    const response = proxy(
      makeRequest("https://example.com/en/nosotros", {
        [X_LOCALE_HEADER]: "es",
      }),
    );
    const forwarded =
      response.headers.get(`x-middleware-request-${X_LOCALE_HEADER}`) ??
      response.headers.get(X_LOCALE_HEADER);
    expect(forwarded).toBe("en");
  });

  it("en /en/preview el header reenviado es 'es'", () => {
    const response = proxy(makeRequest("https://example.com/en/preview/abc"));
    const forwarded =
      response.headers.get(`x-middleware-request-${X_LOCALE_HEADER}`) ??
      response.headers.get(X_LOCALE_HEADER);
    expect(forwarded).toBe("es");
  });

  it("path patológico bajo /en → pasa sin rewrite", () => {
    // defense-in-depth: si el matcher entregara algo fuera del contrato
    const response = proxy(makeRequest("https://example.com/enfoo"));
    expect(response.headers.get("x-middleware-rewrite")).toBeNull();
  });
});
