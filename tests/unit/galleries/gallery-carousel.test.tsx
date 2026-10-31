/**
 * Unit — GalleryCarousel (port del class-image-carousel de StreetMove):
 * crossfade opacity, dots aria-current, keyboard ←/→, a11y de región,
 * 1 imagen sin controles y onError → placeholder.
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { GalleryCarousel } from "@/components/marketing/blocks/gallery-carousel";

const IMAGES = [
  { url: "https://blob.vercel-storage.com/galleries/primera.png", alt: "Primera foto" },
  { url: "https://blob.vercel-storage.com/galleries/segunda.png", alt: "Segunda foto" },
];

describe("GalleryCarousel — a11y y render", () => {
  it("expone región carrusel con nombre, roledescription y contador aria-live", () => {
    render(<GalleryCarousel images={IMAGES} name="Mi galería" />);
    const region = screen.getByRole("region", { name: "Mi galería" });
    expect(region).toHaveAttribute("aria-roledescription", "carrusel");
    expect(region).toHaveAttribute("tabindex", "0");
    expect(screen.getByText("1/2")).toHaveAttribute("aria-live", "polite");
  });

  it("primer slide visible y segundo oculto (crossfade por opacity)", () => {
    const { container } = render(<GalleryCarousel images={IMAGES} name="G" />);
    const slides = container.querySelectorAll("[aria-roledescription] > [aria-hidden]");
    expect(slides).toHaveLength(2);
    expect(slides[0]).toHaveAttribute("aria-hidden", "false");
    expect(slides[0].className).toContain("opacity-100");
    expect(slides[1]).toHaveAttribute("aria-hidden", "true");
    expect(slides[1].className).toContain("opacity-0");
    expect(slides[1].className).toContain("pointer-events-none");
    expect(slides[1].className).toContain("transition-opacity");
  });

  it("dots con aria-current en el slide activo", () => {
    render(<GalleryCarousel images={IMAGES} name="G" />);
    const dot1 = screen.getByLabelText("Ir a imagen 1 de 2");
    const dot2 = screen.getByLabelText("Ir a imagen 2 de 2");
    expect(dot1).toHaveAttribute("aria-current", "true");
    expect(dot2).toHaveAttribute("aria-current", "false");
  });
});

describe("GalleryCarousel — navegación", () => {
  it("botón siguiente avanza (contador + aria-current + crossfade)", () => {
    const { container } = render(<GalleryCarousel images={IMAGES} name="G" />);
    fireEvent.click(screen.getByLabelText("Imagen siguiente de G"));
    expect(screen.getByText("2/2")).toBeInTheDocument();
    const slides = container.querySelectorAll("[aria-roledescription] > [aria-hidden]");
    expect(slides[0]).toHaveAttribute("aria-hidden", "true");
    expect(slides[1]).toHaveAttribute("aria-hidden", "false");
    expect(screen.getByLabelText("Ir a imagen 2 de 2")).toHaveAttribute("aria-current", "true");
  });

  it("keyboard ←/→ sobre la región navega y hace wrap circular", () => {
    render(<GalleryCarousel images={IMAGES} name="G" />);
    const region = screen.getByRole("region", { name: "G" });
    fireEvent.keyDown(region, { key: "ArrowRight" });
    expect(screen.getByText("2/2")).toBeInTheDocument();
    fireEvent.keyDown(region, { key: "ArrowRight" });
    expect(screen.getByText("1/2")).toBeInTheDocument(); // wrap
    fireEvent.keyDown(region, { key: "ArrowLeft" });
    expect(screen.getByText("2/2")).toBeInTheDocument(); // wrap atrás
  });

  it("dot click salta al índice", () => {
    render(<GalleryCarousel images={IMAGES} name="G" />);
    fireEvent.click(screen.getByLabelText("Ir a imagen 2 de 2"));
    expect(screen.getByText("2/2")).toBeInTheDocument();
  });
});

describe("GalleryCarousel — edge cases", () => {
  it("1 imagen → estático sin controles ni contador", () => {
    const { container } = render(
      <GalleryCarousel images={[IMAGES[0]]} name="Una sola" />
    );
    expect(screen.getByRole("img", { name: "Primera foto" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Imagen siguiente de Una sola")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Imagen anterior de Una sola")).not.toBeInTheDocument();
    expect(container.querySelector("button")).not.toBeInTheDocument();
    expect(screen.queryByText(/1\/1/)).not.toBeInTheDocument();
  });

  it("onError → placeholder sin img (carrusel sigue operativo)", () => {
    const { container } = render(
      <GalleryCarousel images={[IMAGES[0]]} name="G" />
    );
    const img = screen.getByRole("img", { name: "Primera foto" });
    fireEvent.error(img);
    expect(container.querySelector("img")).not.toBeInTheDocument();
    expect(container.querySelector(".bg-muted")).toBeInTheDocument();
  });

  it("host no-blob cae a <img> plano (control = CSP img-src)", () => {
    const { container } = render(
      <GalleryCarousel images={[{ url: "https://cdn.ejemplo.com/x.png", alt: "Externa" }]} name="G" />
    );
    const img = container.querySelector("img");
    expect(img).toHaveAttribute("src", "https://cdn.ejemplo.com/x.png");
  });

  it("lista vacía → placeholder estático sin controles", () => {
    const { container } = render(<GalleryCarousel images={[]} name="Vacía" />);
    expect(container.querySelector("button")).not.toBeInTheDocument();
    expect(container.querySelector("img")).not.toBeInTheDocument();
    expect(container.querySelector(".bg-muted")).toBeInTheDocument();
  });
});
