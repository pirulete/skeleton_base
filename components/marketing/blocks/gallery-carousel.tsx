"use client";

import Image from "next/image";
import { useState } from "react";
import { ChevronLeft, ChevronRight, ImageOff } from "lucide-react";

type GallerySlide = { url: string; alt: string };

/**
 * S4/D4: solo blob storage (*.vercel-storage.com) o rutas locales se pasan a
 * next/image (con `unoptimized` no hay runtime del optimizador); cualquier otro
 * host cae a <img> plano (el navegador queda gated por CSP img-src).
 */
function isOptimizableSrc(src: string): boolean {
  if (src.startsWith("/")) return true;
  try {
    return new URL(src).hostname.endsWith(".vercel-storage.com");
  } catch {
    return false;
  }
}

const IMAGE_SIZES = "(max-width: 768px) 100vw, (max-width: 1280px) 75vw, 50vw";

function ErrorPlaceholder() {
  return (
    <div className="flex h-full items-center justify-center bg-muted text-muted-foreground">
      <ImageOff className="h-12 w-12 opacity-20" aria-hidden />
    </div>
  );
}

function GallerySlideView({ src, alt, priority }: { src: string; alt: string; priority?: boolean }) {
  const [errored, setErrored] = useState(false);

  if (errored) return <ErrorPlaceholder />;

  if (isOptimizableSrc(src)) {
    return (
      <Image
        src={src}
        alt={alt}
        fill
        unoptimized
        className="object-cover"
        loading={priority ? undefined : "lazy"}
        priority={priority}
        sizes={IMAGE_SIZES}
        onError={() => setErrored(true)}
      />
    );
  }

  // Host fuera de blob storage (S4): control real = CSP img-src.
  return (
    <img
      src={src}
      alt={alt}
      className="absolute inset-0 h-full w-full object-cover"
      loading={priority ? "eager" : "lazy"}
      onError={() => setErrored(true)}
    />
  );
}

/**
 * Carrusel crossfade de la galería (port de StreetMove `class-image-carousel`):
 * opacity con `transition-opacity duration-300`, dots con `aria-current`,
 * contador `aria-live`, keyboard ←/→ en `role="region"`, y ≤1 imagen →
 * estático sin controles (edge case del spec).
 */
export function GalleryCarousel({ images, name }: { images: GallerySlide[]; name: string }) {
  const [index, setIndex] = useState(0);
  const count = images.length;

  if (count <= 1) {
    const slide = images[0];
    return (
      <div className="relative aspect-[16/9] w-full shrink-0 overflow-hidden bg-muted">
        {slide ? <GallerySlideView src={slide.url} alt={slide.alt} priority /> : <ErrorPlaceholder />}
      </div>
    );
  }

  const goPrev = () => setIndex((i) => (i - 1 + count) % count);
  const goNext = () => setIndex((i) => (i + 1) % count);

  return (
    <div
      role="region"
      aria-roledescription="carrusel"
      aria-label={name}
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") {
          event.preventDefault();
          goPrev();
        } else if (event.key === "ArrowRight") {
          event.preventDefault();
          goNext();
        }
      }}
      className="relative aspect-[16/9] w-full shrink-0 overflow-hidden bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      {images.map((slide, i) => (
        <div
          key={`${slide.url}-${i}`}
          aria-hidden={i !== index}
          className={`absolute inset-0 transition-opacity duration-300 ${
            i === index ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
        >
          <GallerySlideView
            src={slide.url}
            alt={i === index ? slide.alt : ""}
            priority={i === 0}
          />
        </div>
      ))}

      <button
        type="button"
        onClick={goPrev}
        aria-label={`Imagen anterior de ${name}`}
        className="absolute left-2 top-1/2 z-20 -translate-y-1/2 rounded-full bg-background/80 p-1.5 text-foreground shadow-sm transition-colors hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <ChevronLeft className="h-5 w-5" aria-hidden />
      </button>
      <button
        type="button"
        onClick={goNext}
        aria-label={`Imagen siguiente de ${name}`}
        className="absolute right-2 top-1/2 z-20 -translate-y-1/2 rounded-full bg-background/80 p-1.5 text-foreground shadow-sm transition-colors hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <ChevronRight className="h-5 w-5" aria-hidden />
      </button>

      <div className="absolute bottom-2 left-1/2 z-20 flex -translate-x-1/2 gap-1.5">
        {images.map((_, i) => (
          <button
            key={i}
            type="button"
            onClick={() => setIndex(i)}
            aria-label={`Ir a imagen ${i + 1} de ${count}`}
            aria-current={i === index}
            className={`h-1.5 rounded-full transition-all ${
              i === index ? "w-4 bg-primary" : "w-1.5 bg-muted-foreground/50"
            }`}
          />
        ))}
      </div>

      <span
        aria-live="polite"
        className="absolute bottom-2 right-2 z-20 rounded-full bg-background/80 px-2 py-0.5 text-xs text-muted-foreground"
      >
        {index + 1}/{count}
      </span>
    </div>
  );
}
