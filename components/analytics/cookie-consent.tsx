"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { useLocale } from "@/lib/i18n/locale-context";
import { readConsent, reloadPage, writeConsent } from "@/lib/analytics/consent";

/**
 * Banner de cookie consent (Fase N, D9). Sin X de cerrar: dismiss implícito
 * sería reject sin decisión (ePrivacy). Aceptar ⇒ cookie + reload (el layout
 * server inyecta el GTM con la cookie nueva); Rechazar ⇒ cookie + sin tags.
 * `visible` arranca false y se decide en useEffect → sin flash ni mismatch SSR.
 */
export function CookieConsent() {
  const locale = useLocale();
  const t = getDictionary(locale).cookieConsent;
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (readConsent() !== null) return;
    // setTimeout(0) = patrón push-soft-prompt (regla set-state-in-effect).
    const timer = setTimeout(() => setVisible(true), 0);
    return () => clearTimeout(timer);
  }, []);

  if (!visible) return null;

  const decide = (value: "accepted" | "rejected") => {
    writeConsent(value);
    if (value === "accepted") {
      reloadPage();
      return;
    }
    setVisible(false);
  };

  return (
    <div
      role="dialog"
      aria-label={t.title}
      className="fixed inset-x-0 bottom-0 z-50 border-t border-border bg-background p-4 shadow-[0_-2px_10px_rgba(0,0,0,0.1)]"
    >
      <div className="mx-auto flex max-w-4xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <p className="text-sm font-medium">{t.title}</p>
          <p className="text-sm text-muted-foreground">{t.description}</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button variant="outline" size="sm" onClick={() => decide("rejected")}>
            {t.reject}
          </Button>
          <Button size="sm" onClick={() => decide("accepted")}>
            {t.accept}
          </Button>
        </div>
      </div>
    </div>
  );
}
