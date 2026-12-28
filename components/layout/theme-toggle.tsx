"use client"

import * as React from "react"
import { useTheme } from "next-themes"
import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

const OPTIONS = [
  { value: "light", label: "Claro", Icon: SunIcon },
  { value: "dark", label: "Oscuro", Icon: MoonIcon },
  { value: "system", label: "Sistema", Icon: MonitorIcon },
] as const;

/**
 * Selector de tema Claro/Oscuro/Sistema (Fase 4 — dark mode).
 *
 * El estado activo solo se pinta tras hidratar (`mounted`): `useTheme()`
 * lee localStorage y en el server render no coincide con el HTML inicial →
 * sin este gate habría mismatch de hidratación.
 */
export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  // Gate anti hydration-mismatch SIN setState en effect (patrón del
  // locale-switcher del repo): server snapshot = false, cliente = true.
  const noopSubscribe = () => () => {};
  const mounted = React.useSyncExternalStore(noopSubscribe, () => true, () => false);

  return (
    <div role="group" aria-label="Apariencia" className="flex flex-wrap gap-2">
      {OPTIONS.map(({ value, label, Icon }) => {
        const active = mounted && theme === value;
        return (
          <Button
            key={value}
            type="button"
            size="sm"
            variant={active ? "default" : "outline"}
            aria-pressed={active}
            onClick={() => setTheme(value)}
            className={cn(!active && "text-muted-foreground")}
            data-testid={`theme-${value}`}
          >
            <Icon className="mr-1.5 h-4 w-4" aria-hidden />
            {label}
          </Button>
        );
      })}
    </div>
  );
}
