/**
 * Unit — SSR-safety del header público (fix Fase 1.1, patrón H6).
 *
 * `Drawer.Content` de vaul ejecuta `document.body` en render (useScaleBackground):
 * en el server render (node, sin `document`) eso revienta con
 * "document is not defined" → 500 en `/` y `/login` en cuanto el CMS tiene
 * navLinks. El gate `mounted` (useSyncExternalStore con server-snapshot false)
 * impide que Drawer.Content viaje en el HTML del servidor.
 *
 * Corre en el environment `node` por defecto de Jest (sin `document`), que es
 * exactamente el entorno del RSC/SSR.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { MarketingHeader } from "@/components/layout/header";
import type { NavigationData } from "@/lib/marketing/types";

const NAV_WITH_LINKS: NavigationData = {
  siteName: "Street Skeleton",
  logo: "",
  navLinks: [
    { label: "Clases", href: "/clases" },
    { label: "Planes", href: "/planes" },
  ],
  footerLinks: [],
};

const NAV_EMPTY: NavigationData = {
  siteName: "Street Skeleton",
  logo: "",
  navLinks: [],
  footerLinks: [],
};

describe("MarketingHeader — SSR-safety del drawer vaul", () => {
  it("navLinks presentes → NO lanza en server render (sin document)", () => {
    expect(() =>
      renderToStaticMarkup(<MarketingHeader navigation={NAV_WITH_LINKS} locale="es" />)
    ).not.toThrow();
  });

  it("el Drawer.Content NO viaja en el HTML del servidor", () => {
    const html = renderToStaticMarkup(
      <MarketingHeader navigation={NAV_WITH_LINKS} locale="es" />
    );
    // Trigger sí (Root/Trigger no tocan document y deben estar en el HTML)…
    expect(html).toContain("Abrir menú");
    // …pero el panel (que toca document.body) no.
    expect(html).not.toContain("fixed inset-y-0 right-0");
    expect(html).not.toContain("Menú</p>");
  });

  it("navLinks vacías → sin drawer (fallback mínimo)", () => {
    const html = renderToStaticMarkup(<MarketingHeader navigation={NAV_EMPTY} locale="es" />);
    expect(html).not.toContain("Abrir menú");
    expect(html).not.toContain("fixed inset-y-0 right-0");
  });

  it("el nav desktop sigue renderizando los links en SSR", () => {
    const html = renderToStaticMarkup(
      <MarketingHeader navigation={NAV_WITH_LINKS} locale="es" />
    );
    expect(html).toContain("Clases");
    expect(html).toContain("Planes");
  });
});
