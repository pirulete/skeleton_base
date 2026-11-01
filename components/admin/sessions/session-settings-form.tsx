"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Form del TTL global de sesión (PUT /api/admin/session-settings).
 * Input 1..1440 minutos; Sonner éxito/error 400 (patrón admin de casa).
 */
export function SessionSettingsForm({ initialTtl }: { initialTtl: number }) {
  const [ttl, setTtl] = useState(String(initialTtl));
  const [saving, setSaving] = useState(false);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = Number(ttl);
    if (!Number.isInteger(value) || value < 1 || value > 1440) {
      toast.error("El TTL debe ser un entero entre 1 y 1440 minutos");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/admin/session-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accessTokenTtl: value }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(body?.error || `Error ${res.status}`);
        return;
      }
      toast.success("TTL de sesión actualizado");
    } catch {
      toast.error("Error de red");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="max-w-md space-y-4 p-6">
      <div>
        <h2 className="text-base font-semibold">TTL de sesión</h2>
        <p className="text-sm text-muted-foreground">
          Duración del access token en minutos (1–1440). El cambio surte
          efecto en la próxima ventana deslizante de cada usuario.
        </p>
      </div>
      <form onSubmit={save} className="flex items-end gap-3">
        <div className="space-y-2">
          <Label htmlFor="session-ttl">Minutos</Label>
          <Input
            id="session-ttl"
            type="number"
            min={1}
            max={1440}
            value={ttl}
            onChange={(e) => setTtl(e.target.value)}
            className="w-32"
          />
        </div>
        <Button type="submit" disabled={saving}>
          {saving ? "Guardando…" : "Guardar"}
        </Button>
      </form>
    </Card>
  );
}
