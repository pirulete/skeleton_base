/**
 * Unit — publicHref (AC1): draft → /preview/{id}, published → /{slug},
 * home publicado → / (el slug home está reservado: /home daría notFound()).
 * @jest-environment node
 */
import { publicHref } from "@/lib/marketing/public-href";

describe("publicHref", () => {
  it("draft → /preview/{id}", () => {
    expect(
      publicHref({ id: "11111111-2222-3333-4444-555555555555", slug: "promo-verano", status: "draft" })
    ).toBe("/preview/11111111-2222-3333-4444-555555555555");
  });

  it("published → /{slug}", () => {
    expect(publicHref({ id: "p1", slug: "promo-verano", status: "published" })).toBe("/promo-verano");
  });

  it("published home → / (nunca /home: slug reservado)", () => {
    expect(publicHref({ id: "p2", slug: "home", status: "published" })).toBe("/");
  });

  it("draft ignora slug home → /preview/{id}", () => {
    expect(publicHref({ id: "p3", slug: "home", status: "draft" })).toBe("/preview/p3");
  });
});
