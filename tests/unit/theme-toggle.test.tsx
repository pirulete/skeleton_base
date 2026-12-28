/**
 * Unit — Selector de tema (Fase 4 — dark mode).
 *
 * Renderiza dentro del ThemeProvider real (next-themes) en jsdom: verifica
 * las 3 opciones, el aria-pressed y que elegir "Oscuro" setee `class="dark"`
 * en <html> (que es lo que la variante `dark` de Tailwind consume).
 * @jest-environment jsdom
 */
import * as React from "react"
import { act, fireEvent, render, screen } from "@testing-library/react"

import { ThemeProvider } from "@/components/layout/theme-provider"
import { ThemeToggle } from "@/components/layout/theme-toggle"

function renderToggle() {
  return render(
    <ThemeProvider>
      <ThemeToggle />
    </ThemeProvider>
  );
}

// jsdom no implementa matchMedia (next-themes lo usa para `system`).
beforeAll(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: jest.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    })),
  });
});

describe("ThemeToggle", () => {
  beforeEach(() => {
    document.documentElement.removeAttribute("class");
    window.localStorage.clear();
  });

  it("renderiza las 3 opciones (Claro/Oscuro/Sistema)", () => {
    renderToggle();
    expect(screen.getByTestId("theme-light")).toBeDefined();
    expect(screen.getByTestId("theme-dark")).toBeDefined();
    expect(screen.getByTestId("theme-system")).toBeDefined();
    expect(screen.getByRole("group", { name: "Apariencia" })).toBeDefined();
  });

  it("elegir Oscuro setea class=\"dark\" en <html> (lo consume la variante dark)", () => {
    renderToggle();
    act(() => {
      fireEvent.click(screen.getByTestId("theme-dark"));
    });
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(screen.getByTestId("theme-dark").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("theme-light").getAttribute("aria-pressed")).toBe("false");
  });

  it("volver a Claro quita la clase oscura", () => {
    renderToggle();
    act(() => {
      fireEvent.click(screen.getByTestId("theme-dark"));
    });
    act(() => {
      fireEvent.click(screen.getByTestId("theme-light"));
    });
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(screen.getByTestId("theme-light").getAttribute("aria-pressed")).toBe("true");
  });

  it("la elección persiste en localStorage (next-themes: theme)", () => {
    renderToggle();
    act(() => {
      fireEvent.click(screen.getByTestId("theme-dark"));
    });
    expect(window.localStorage.getItem("theme")).toBe("dark");
  });
});
