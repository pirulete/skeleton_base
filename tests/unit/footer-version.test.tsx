/**
 * Unit — Badge de versión en el footer (fix Fase 2.3).
 * - `APP_VERSION` deriva de package.json (fuente única, no puede divergir).
 * - El footer renderiza `v<versión> · fecha` en `data-testid="app-version"`.
 * @jest-environment jsdom
 */
import * as React from "react";
import { render, screen } from "@testing-library/react";

jest.mock("next/navigation", () => ({
  usePathname: () => "/",
}));

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: React.ComponentProps<"a">) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { MarketingFooter } from "@/components/layout/footer";
import { APP_VERSION, BUILD_DATE } from "@/lib/constants/version";
import packageJson from "@/package.json";
import type { NavigationData } from "@/lib/marketing/types";

const NAV: NavigationData = {
  siteName: "Skeleton",
  logo: "",
  navLinks: [],
  footerLinks: [{ label: "Términos", href: "/terminos-y-condiciones" }],
};

describe("lib/constants/version", () => {
  it("APP_VERSION es package.json version con prefijo v (fuente única)", () => {
    expect(APP_VERSION).toBe(`v${packageJson.version}`);
  });

  it("BUILD_DATE tiene formato YYYY-MM-DD", () => {
    expect(BUILD_DATE).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("MarketingFooter — badge de versión", () => {
  it("renderiza v<versión> · fecha en el footer", () => {
    render(<MarketingFooter navigation={NAV} locale="es" />);
    const badge = screen.getByTestId("app-version");
    expect(badge.textContent).toContain(APP_VERSION);
    expect(badge.textContent).toContain(BUILD_DATE);
  });

  it("el badge es visible (no oculto) y va junto al copyright", () => {
    render(<MarketingFooter navigation={NAV} locale="es" />);
    const badge = screen.getByTestId("app-version");
    expect(badge.className).not.toContain("sr-only");
    expect(badge.className).not.toContain("hidden");
    expect(badge.closest("footer")).not.toBeNull();
  });
});
