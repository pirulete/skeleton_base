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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { adminCreateUserSchema, ROLES } from "@/lib/validations/user";
import type { UserSafe } from "@/lib/db/queries/users";

const ROLE_LABELS: Record<(typeof ROLES)[number], string> = {
  USER: "Usuario",
  EDITOR: "Editor",
  ADMIN: "Admin",
  SUPER_ADMIN: "Super admin",
};

/**
 * Dialog de creación de usuario (Fase M §5): el servidor genera la contraseña
 * temporal y la emite SOLO en el 201 — se muestra una vez con botón Copy y
 * aviso explícito de que no volverá a mostrarse.
 */
export function CreateUserDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [role, setRole] = useState<string>("USER");
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<{ user: UserSafe; temporaryPassword: string } | null>(
    null
  );

  const reset = () => {
    setEmail("");
    setFirstName("");
    setLastName("");
    setRole("USER");
    setCreated(null);
    setSaving(false);
  };

  const create = async () => {
    const parsed = adminCreateUserSchema.safeParse({ email, firstName, lastName, role });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Datos inválidos");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        if (res.status === 409 && body?.error === "EMAIL_TAKEN") {
          toast.error("El email ya está registrado");
          return;
        }
        throw new Error(body?.error ?? `Error ${res.status}`);
      }
      const body = (await res.json()) as { user: UserSafe; temporaryPassword: string };
      setCreated(body);
      onCreated();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Error al crear el usuario");
    } finally {
      setSaving(false);
    }
  };

  const copyPassword = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.temporaryPassword);
      toast.success("Contraseña copiada");
    } catch {
      toast.error("No se pudo copiar — selecciónala manualmente");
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
        <Button size="sm">Crear usuario</Button>
      </DialogTrigger>
      <DialogContent>
        {created ? (
          <>
            <DialogHeader>
              <DialogTitle>Usuario creado</DialogTitle>
              <DialogDescription>
                {created.user.firstName} {created.user.lastName} ({created.user.email}) nació con
                estado TEMPORARY: deberá cambiar la contraseña en su primer login.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="temp-password">Contraseña temporal</Label>
              <div className="flex gap-2">
                <Input
                  id="temp-password"
                  readOnly
                  value={created.temporaryPassword}
                  className="font-mono"
                  onFocus={(e) => e.currentTarget.select()}
                />
                <Button variant="outline" onClick={copyPassword}>
                  Copiar
                </Button>
              </div>
              <p className="text-sm font-medium text-destructive" role="alert">
                Guardala ahora: no volverá a mostrarse.
              </p>
            </div>
            <DialogFooter>
              <Button onClick={() => setOpen(false)}>Cerrar</Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Crear usuario</DialogTitle>
              <DialogDescription>
                La contraseña temporal la genera el servidor y se muestra una sola vez.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="create-email">Email</Label>
              <Input
                id="create-email"
                type="email"
                value={email}
                disabled={saving}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="create-first">Nombre</Label>
                <Input
                  id="create-first"
                  value={firstName}
                  disabled={saving}
                  onChange={(e) => setFirstName(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="create-last">Apellido</Label>
                <Input
                  id="create-last"
                  value={lastName}
                  disabled={saving}
                  onChange={(e) => setLastName(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="create-role">Rol</Label>
              <Select value={role} onValueChange={setRole} disabled={saving}>
                <SelectTrigger id="create-role" aria-label="Rol">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ROLES.map((r) => (
                    <SelectItem key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>
                Cancelar
              </Button>
              <Button onClick={create} disabled={saving}>
                {saving && <RefreshCw className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
                Crear usuario
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
