/**
 * Unit — Cookie consent (Fase N, D9): readConsent (localStorage → fallback
 * cookie), writeConsent (cookie 365d + localStorage + dataLayer) y el banner
 * (sin decisión ⇒ visible; aceptar ⇒ cookie + reload; rechazar ⇒ cookie sin
 * reload; sin X de cerrar — ePrivacy).
 * `reloadPage` se mockea porque jsdom no implementa `location.reload`.
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { CookieConsent } from "@/components/analytics/cookie-consent";
import {
  CONSENT_COOKIE,
  readConsent,
  reloadPage,
  writeConsent,
} from "@/lib/analytics/consent";

jest.mock("@/lib/analytics/consent", () => ({
  ...jest.requireActual("@/lib/analytics/consent"),
  reloadPage: jest.fn(),
}));

const dataLayer = (): Array<Record<string, unknown>> => (window.dataLayer ??= []);

function clearState() {
  window.localStorage.clear();
  document.cookie = `${CONSENT_COOKIE}=; path=/; max-age=0`;
  delete window.dataLayer;
}

describe("consent — readConsent/writeConsent", () => {
  beforeEach(clearState);

  it("sin decisión ⇒ null", () => {
    expect(readConsent()).toBeNull();
  });

  it("solo cookie ⇒ la lee (fallback server-side)", () => {
    document.cookie = `${CONSENT_COOKIE}=rejected; path=/`;
    expect(readConsent()).toBe("rejected");
  });

  it("localStorage tiene prioridad sobre la cookie", () => {
    document.cookie = `${CONSENT_COOKIE}=rejected; path=/`;
    window.localStorage.setItem(CONSENT_COOKIE, "accepted");
    expect(readConsent()).toBe("accepted");
  });

  it("valor inválido en la cookie ⇒ null", () => {
    document.cookie = `${CONSENT_COOKIE}=whatever; path=/`;
    expect(readConsent()).toBeNull();
  });

  it("writeConsent('accepted') ⇒ cookie + localStorage + dataLayer marketing:true", () => {
    writeConsent("accepted");
    expect(readConsent()).toBe("accepted");
    expect(document.cookie).toContain(`${CONSENT_COOKIE}=accepted`);
    expect(window.localStorage.getItem(CONSENT_COOKIE)).toBe("accepted");
    expect(dataLayer()).toContainEqual({ event: "consent_update", marketing: true });
  });

  it("writeConsent('rejected') ⇒ dataLayer marketing:false", () => {
    writeConsent("rejected");
    expect(readConsent()).toBe("rejected");
    expect(dataLayer()).toContainEqual({ event: "consent_update", marketing: false });
  });
});

describe("CookieConsent — banner", () => {
  beforeEach(() => {
    clearState();
    jest.clearAllMocks();
  });

  it("sin decisión ⇒ banner visible con Aceptar/Rechazar", async () => {
    render(<CookieConsent />);
    expect(
      await screen.findByRole("dialog", { name: "Cookies y analítica" })
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Aceptar" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rechazar" })).toBeInTheDocument();
  });

  it("con decisión previa ⇒ sin banner (sin flash)", () => {
    window.localStorage.setItem(CONSENT_COOKIE, "accepted");
    render(<CookieConsent />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("Aceptar ⇒ cookie accepted + reload (gate GTM server-side)", async () => {
    render(<CookieConsent />);
    fireEvent.click(await screen.findByRole("button", { name: "Aceptar" }));
    expect(document.cookie).toContain(`${CONSENT_COOKIE}=accepted`);
    expect(reloadPage).toHaveBeenCalledTimes(1);
  });

  it("Rechazar ⇒ cookie rejected, sin reload, banner oculto", async () => {
    render(<CookieConsent />);
    fireEvent.click(await screen.findByRole("button", { name: "Rechazar" }));
    expect(document.cookie).toContain(`${CONSENT_COOKIE}=rejected`);
    expect(reloadPage).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("sin X de cerrar: solo 2 botones (dismiss implícito = reject, ePrivacy)", async () => {
    render(<CookieConsent />);
    const dialog = await screen.findByRole("dialog");
    expect(dialog.querySelectorAll("button")).toHaveLength(2);
  });
});
