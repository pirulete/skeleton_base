/**
 * Unit — GTM condicional (AC4): sin gtmId → 0 tags; con gtmId → snippet estándar.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { GoogleTagManager } from "@/components/analytics/google-tag-manager";

describe("GoogleTagManager", () => {
  it("gtmId null → no renderiza nada (0 requests a googletagmanager)", () => {
    const html = renderToStaticMarkup(<GoogleTagManager gtmId={null} />);
    expect(html).toBe("");
    expect(html).not.toContain("googletagmanager.com");
  });

  it("con gtmId → script async + noscript iframe", () => {
    const html = renderToStaticMarkup(<GoogleTagManager gtmId="GTM-TEST123" />);
    expect(html).toContain("https://www.googletagmanager.com/gtm.js?id=");
    expect(html).toContain("GTM-TEST123");
    expect(html).toContain("https://www.googletagmanager.com/ns.html?id=GTM-TEST123");
    expect(html).toContain("dataLayer");
    expect(html).toContain("<noscript>");
  });
});
