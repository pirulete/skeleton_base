"use client";

import { useIdleTimeout } from "@/hooks/useIdleTimeout";

/** Isla client mínima: montar en los layouts `(app)` y `admin` (Fase N, F2). */
export function IdleTimeoutWrapper() {
  useIdleTimeout();
  return null;
}
