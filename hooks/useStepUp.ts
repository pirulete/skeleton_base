"use client";

import { useCallback, useState } from "react";

/**
 * Step-up re-auth (Fase N, F3) — verifica el password contra
 * `POST /api/auth/step-up/verify`. El server setea la cookie httpOnly firmada
 * que alimenta el claim `stepUpVerifiedAt`: nada que guardar en client, el
 * caller solo reintenta su acción original al resolver true.
 */
export function useStepUp() {
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const verify = useCallback(async (password: string, action?: string): Promise<boolean> => {
    setIsVerifying(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/step-up/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action ? { password, action } : { password }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setError(body?.error ?? "No se pudo verificar. Inténtalo de nuevo.");
        return false;
      }
      return true;
    } catch {
      setError("No se pudo conectar. Inténtalo de nuevo.");
      return false;
    } finally {
      setIsVerifying(false);
    }
  }, []);

  return { verify, isVerifying, error };
}
