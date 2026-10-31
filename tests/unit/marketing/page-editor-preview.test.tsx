/**
 * Unit — tab Preview del PageEditor: iframe /preview/{id}?v=, badge "Borrador",
 * link "Abrir en pestaña", dirty banner honesto (syncedSections vs sections).
 * O1 (design-review): bloque de mocks incluye next/navigation (useRouter del editor,
 * precedente tests/unit/auth/admin-guard.test.ts) — sin él el render lanza.
 * @jest-environment jsdom
 */
jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: jest.fn(), push: jest.fn() }),
}));
jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));
jest.mock("@/components/admin/marketing/section-stack", () => ({
  SectionStack: ({
    onSectionsChange,
  }: {
    onSectionsChange: (next: unknown[], opts?: { persisted?: boolean }) => void;
  }) => (
    <div>
      <button
        data-testid="opt"
        onClick={() =>
          onSectionsChange([{ id: "s2", blockType: "hero", config: {}, sortOrder: 1024 }], {
            persisted: false,
          })
        }
      >
        opt
      </button>
      <button
        data-testid="persist"
        onClick={() => onSectionsChange([{ id: "s2", blockType: "hero", config: {}, sortOrder: 1024 }])}
      >
        persist
      </button>
    </div>
  ),
}));

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PageEditor, type PageEditorProps } from "@/components/admin/marketing/page-editor";

const PAGE_ID = "11111111-2222-3333-4444-555555555555";
const INITIAL_SECTION = { id: "s1", blockType: "hero", config: {}, sortOrder: 0 };

function props(overrides: Partial<PageEditorProps["page"]> = {}): PageEditorProps {
  return {
    page: {
      id: PAGE_ID,
      slug: "promo",
      title: "Promo",
      seoTitle: null,
      seoDescription: null,
      status: "draft",
      ...overrides,
    },
    sections: [INITIAL_SECTION],
  };
}

/** jsdom no implementa ResizeObserver (gotcha §3.8): stub + getBoundingClientRect().width = 1200. */
beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.getBoundingClientRect = () =>
    ({ width: 1200, height: 600, top: 0, left: 0, right: 1200, bottom: 600, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
});

afterEach(() => {
  jest.restoreAllMocks();
});

function openPreviewTab() {
  const trigger = screen.getByRole("tab", { name: "Preview" });
  fireEvent.mouseDown(trigger);
  fireEvent.focus(trigger); // Radix Tabs activa por focus (activationMode automatic)
}

describe("PageEditor — tab Preview", () => {
  it("iframe apunta a /preview/{id}?v=0 con width 1440 y title; badge Borrador en draft", () => {
    render(<PageEditor {...props()} />);
    openPreviewTab();
    const frame = screen.getByTitle("Vista temporal de la página") as HTMLIFrameElement;
    expect(frame).toBeInTheDocument();
    expect(frame.getAttribute("src")).toBe(`/preview/${PAGE_ID}?v=0`);
    expect(frame.getAttribute("width")).toBe("1440");
    expect(screen.getByText("Borrador")).toBeInTheDocument(); // badge chrome del editor (D4)
  });

  it("link Abrir en pestaña → /preview/{id} con target _blank", () => {
    render(<PageEditor {...props()} />);
    openPreviewTab();
    const link = screen.getByRole("link", { name: /Abrir en pestaña/ });
    expect(link).toHaveAttribute("href", `/preview/${PAGE_ID}`);
    expect(link).toHaveAttribute("target", "_blank");
  });

  it("published → sin badge Borrador y con botón Ver página → /{slug}", () => {
    render(<PageEditor {...props({ status: "published" })} />);
    openPreviewTab();
    expect(screen.queryByText("Borrador")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ver página/ })).toHaveAttribute("href", "/promo");
  });

  it("dirty banner: oculto al montar → visible con persisted:false → oculto con persist real", () => {
    render(<PageEditor {...props()} />);
    // Los botones del SectionStack mock viven en el tab Editar (Radix desmonta el inactivo)
    fireEvent.click(screen.getByTestId("opt")); // reorder optimista: { persisted: false }
    openPreviewTab();
    expect(screen.getByText(/Tienes cambios sin guardar/)).toBeVisible();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Editar" }));
    fireEvent.focus(screen.getByRole("tab", { name: "Editar" }));
    fireEvent.click(screen.getByTestId("persist")); // persist real: default
    openPreviewTab();
    expect(screen.queryByText(/Tienes cambios sin guardar/)).not.toBeInTheDocument();
  });

  it("savePage (Guardar) refresca el iframe con ?v= nuevo (cache-bust D8)", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ page: { ...props().page, title: "Promo edited" } }),
    }) as unknown as typeof fetch;
    render(<PageEditor {...props()} />);
    openPreviewTab();
    const frame = screen.getByTitle("Vista temporal de la página") as HTMLIFrameElement;
    expect(frame.getAttribute("src")).toBe(`/preview/${PAGE_ID}?v=0`);

    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => {
      expect(frame.getAttribute("src")).toMatch(new RegExp(`^/preview/${PAGE_ID}\\?v=[1-9]\\d*$`));
    });
  });
});
