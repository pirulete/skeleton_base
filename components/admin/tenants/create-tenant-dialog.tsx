"use client";

import { useState } from "react";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { tenantCreateSchema } from "@/lib/validations/tenant";

/**
 * Dialog de registro de tenant (Fase Q): slug obligatorio (+ name opcional).
 * Validación Zod en cliente (mismo schema que el endpoint) y errores 400/409
 * del servidor traducidos a Sonner.
 */
export function CreateTenantDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  const reset = () => {
    setSlug("");
    setName("");
    setSaving(false);
  };

  const create = async () => {
    const parsed = tenantCreateSchema.safeParse({
      slug,
      name: name.trim() ? name.trim() : undefined,
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Datos inválidos");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/admin/tenants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        if (res.status === 409) {
          toast.error("Ya existe un tenant con ese slug");
          return;
        }
        throw new Error(body?.error ?? `Error ${res.status}`);
      }
      toast.success(`Tenant ${parsed.data.slug} registrado`);
      setOpen(false);
      reset();
      onCreated();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Error al registrar el tenant");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm">Registrar tenant</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Registrar tenant</DialogTitle>
          <DialogDescription>
            Crea la fila en public.tenants. El schema Postgres se crea después con
            scripts/provision-tenant.ts.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="tenant-slug">Slug</Label>
          <Input
            id="tenant-slug"
            placeholder="acme"
            value={slug}
            disabled={saving}
            onChange={(e) => setSlug(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            Solo minúsculas, números y guion bajo (2-100 caracteres). Inmutable.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="tenant-name">Nombre (opcional)</Label>
          <Input
            id="tenant-name"
            placeholder="Acme"
            value={name}
            disabled={saving}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={create} disabled={saving}>
            {saving && <RefreshCw className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
            Registrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
