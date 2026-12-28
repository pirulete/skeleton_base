/**
 * Regresión — Fix Fase 2.1: el X de cierre no debe desaparecer al scrollear.
 *
 * El X de `DialogContent` es `absolute` y su contenedor de posicionamiento es
 * el propio `[data-slot="dialog-content"]` (`fixed`). Si el scroll del diálogo
 * vive en esa raíz, el X sube con el contenido y desaparece en mobile (donde
 * casi todo scrollea). Patrón correcto: la raíz NO scrollea (`flex flex-col` +
 * `max-h-*`) y el scroll vive en un wrapper interno hermano del X.
 *
 * Incluye guard estático: falla si algún consumidor vuelve a poner
 * `overflow-y-auto` en la raíz de un `<DialogContent>`.
 * @jest-environment jsdom
 */
import * as React from "react";
import { render, screen } from "@testing-library/react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { LocaleProvider } from "@/lib/i18n/locale-context";
import * as fs from "fs";
import * as path from "path";

const LongContent = () => (
  <Dialog open>
    <DialogContent
      aria-describedby="dialog-desc-anchor"
      className="max-h-[90vh] flex flex-col sm:max-w-lg"
    >
      <DialogHeader>
        <DialogTitle>Diálogo largo</DialogTitle>
        <DialogDescription id="dialog-desc-anchor">Descripción</DialogDescription>
      </DialogHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto" data-testid="scroller">
        {Array.from({ length: 50 }).map((_, i) => (
          <p key={i}>Fila {i}</p>
        ))}
      </div>
    </DialogContent>
  </Dialog>
);

describe("Dialog close button (X) — anclado fuera del scroll", () => {
  it("el X es hijo directo de dialog-content: no vive dentro del scroller", () => {
    render(<LongContent />);

    const content = document.querySelector("[data-slot='dialog-content']");
    expect(content).not.toBeNull();

    const closeButton = content!.querySelector("[data-slot='dialog-close']");
    expect(closeButton).not.toBeNull();
    expect(closeButton!.parentElement).toBe(content);

    const scroller = screen.getByTestId("scroller");
    expect(scroller.contains(closeButton)).toBe(false);
  });

  it("la raíz del diálogo no scrollea: el scroll vive en el wrapper interno", () => {
    render(<LongContent />);

    const content = document.querySelector("[data-slot='dialog-content']");
    expect(content?.getAttribute("class")).not.toContain("overflow-y-auto");
    expect(content?.getAttribute("class")).toContain("max-h-[90vh]");
    expect(content?.getAttribute("class")).toContain("flex flex-col");
    expect(screen.getByTestId("scroller").className).toContain("overflow-y-auto");
  });

  it("el X tiene aria-label localizado y área de toque ≥32px (p-2)", () => {
    const { unmount } = render(<LongContent />);
    const closeButton = document.querySelector("[data-slot='dialog-close']");
    expect(closeButton?.getAttribute("aria-label")).toBe("Cerrar");
    expect(closeButton?.getAttribute("class")).toContain("p-2");
    // Sin sr-only "Close" en inglés hardcodeado.
    expect(closeButton?.textContent).not.toContain("Close");
    unmount();

    render(
      <LocaleProvider locale="en">
        <LongContent />
      </LocaleProvider>
    );
    expect(
      document.querySelector("[data-slot='dialog-close']")?.getAttribute("aria-label")
    ).toBe("Close");
  });
});

describe("guard estático — consumidores de DialogContent", () => {
  const ROOTS = ["app", "components"];
  const files: string[] = [];

  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(tsx|ts)$/.test(entry.name)) files.push(full);
    }
  }

  it("ningún <DialogContent> scrollea en la raíz (rompería el anclaje del X)", () => {
    ROOTS.forEach((r) => walk(path.join(process.cwd(), r)));
    const offenders = files.filter((f) => {
      const src = fs.readFileSync(f, "utf8");
      return /<DialogContent[^>]*overflow-y-auto/.test(src);
    });
    expect(offenders).toEqual([]);
  });

  it("todo <DialogContent> con max-h declara flex flex-col (wrapper interno)", () => {
    const offenders = files.filter((f) => {
      const src = fs.readFileSync(f, "utf8");
      const opens = src.match(/<DialogContent[^>]*max-h-[^>]*/g) ?? [];
      return opens.some((tag) => !tag.includes("flex flex-col"));
    });
    expect(offenders).toEqual([]);
  });
});
