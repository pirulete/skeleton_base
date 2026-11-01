/**
 * Cookie consent (Fase N, D9) — decisión accepted/rejected persistida en
 * cookie NO httpOnly (365d, SameSite=Lax, path /) escrita por el banner client.
 * El gate del GTM es SERVER-side: `app/(public)/layout.tsx` lee la cookie con
 * `cookies()` y pasa `gtmId=null` salvo que sea "accepted" (el GTM es server
 * component — inyectarlo desde client duplicaría el snippet y el `<noscript>`).
 * localStorage es el espejo client-side que decide mostrar el banner sin flash.
 */
export const CONSENT_COOKIE = "cookie_consent";
export type ConsentValue = "accepted" | "rejected";

/** Lee la decisión: localStorage (rápido, client) → fallback cookie. */
export function readConsent(): ConsentValue | null {
  if (typeof window === "undefined") return null;
  try {
    const stored = window.localStorage.getItem(CONSENT_COOKIE);
    if (stored === "accepted" || stored === "rejected") return stored;
  } catch {
    // localStorage no disponible (modo privado) → fallback a la cookie.
  }
  const match = document.cookie
    .split("; ")
    .find((c) => c.startsWith(`${CONSENT_COOKIE}=`));
  const value = match?.slice(CONSENT_COOKIE.length + 1);
  return value === "accepted" || value === "rejected" ? value : null;
}

/** Persiste la decisión (cookie + localStorage) y notifica a dataLayer (si hay). */
export function writeConsent(value: ConsentValue): void {
  if (typeof window === "undefined") return;
  document.cookie = `${CONSENT_COOKIE}=${value}; path=/; max-age=31536000; SameSite=Lax`;
  try {
    window.localStorage.setItem(CONSENT_COOKIE, value);
  } catch {
    // Best-effort: sin localStorage la cookie sola sostiene el gate server-side.
  }
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ event: "consent_update", marketing: value === "accepted" });
}

/**
 * Recarga el documento para que el layout server re-lea la cookie (D9: el GTM
 * vive en el layout server — un `location.reload()` desde client es la única
 * forma de aplicar el gate sin un endpoint). Extraído para poder mockearlo en
 * unit tests (jsdom no implementa `location.reload`).
 */
export function reloadPage(): void {
  window.location.reload();
}

declare global {
  interface Window {
    dataLayer?: Array<Record<string, unknown>>;
  }
}
