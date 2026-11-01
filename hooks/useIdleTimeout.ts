"use client";

import { useEffect } from "react";
import { signOut } from "next-auth/react";

const ACTIVITY_EVENTS = ["mousemove", "keydown", "scroll", "touchstart"] as const;
const THROTTLE_MS = 1_000;

/**
 * Idle timeout de sesión (Fase N, F2) — env-driven, default OFF.
 * `NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES=0` (default) ⇒ return temprano con CERO
 * listeners (sin costo cuando está desactivado). >0 ⇒ setTimeout reiniciado
 * por actividad del usuario (throttle 1s) ⇒ `signOut` a `/login?reason=idle`.
 * Consumido por `components/auth/idle-timeout-wrapper.tsx` (isla client en los
 * layouts `(app)` y `admin` — ambos son server puros, sin conflicto de providers).
 */
export function useIdleTimeout(): void {
  const minutes = Number(process.env.NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES ?? 0);

  useEffect(() => {
    if (!Number.isFinite(minutes) || minutes <= 0) return;

    let lastActivity = 0;
    let timer: ReturnType<typeof setTimeout>;

    const expire = () => {
      void signOut({ redirectTo: "/login?reason=idle" });
    };

    const resetTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(expire, minutes * 60_000);
    };

    const onActivity = () => {
      const now = Date.now();
      if (now - lastActivity < THROTTLE_MS) return;
      lastActivity = now;
      resetTimer();
    };

    resetTimer();
    for (const event of ACTIVITY_EVENTS) {
      window.addEventListener(event, onActivity, { passive: true });
    }
    return () => {
      clearTimeout(timer);
      for (const event of ACTIVITY_EVENTS) {
        window.removeEventListener(event, onActivity);
      }
    };
  }, [minutes]);
}
