"use client";

import { useState } from "react";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ROLES } from "@/lib/validations/user";
import { StepUpModal } from "@/components/auth/step-up-modal";
import type { UserSafe } from "@/lib/db/queries/users";

type PendingPatch = {
  url: string;
  body: Record<string, string>;
  success: string;
  action: string;
};

/**
 * Acciones por fila: cambio de rol (Select directo) + lock/unlock con
 * AlertDialog. Errores 409 → toast con el mensaje del código
 * (SELF_DEMOTE / LAST_SUPER_ADMIN / SELF_LOCK). Fase N (F3): un 403
 * STEP_UP_REQUIRED abre el modal de re-auth y, tras verificar, se reintenta
 * el MISMO PATCH (el server setea la cookie de step-up).
 */
export function UserActions({
  user,
  onChanged,
}: {
  user: UserSafe;
  onChanged: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState<PendingPatch | null>(null);

  const showError = (status: number, body: { error?: string } | null) => {
    const code = body?.error as string | undefined;
    const MESSAGES: Record<string, string> = {
      SELF_DEMOTE: "No puedes cambiar tu propio rol",
      LAST_SUPER_ADMIN: "No se puede degradar ni bloquear al último SUPER_ADMIN",
      SELF_LOCK: "No puedes bloquearte a ti mismo",
    };
    toast.error(
      (code && MESSAGES[code]) || body?.error || `Error ${status}`
    );
  };

  const patch = async (url: string, body: Record<string, string>, success: string) => {
    setSaving(true);
    try {
      const res = await fetch(url, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        if (res.status === 403 && data?.code === "STEP_UP_REQUIRED") {
          setPending({
            url,
            body,
            success,
            action: url.endsWith("/role") ? "admin.users.role" : "admin.users.status",
          });
          return;
        }
        showError(res.status, data);
        return;
      }
      toast.success(success);
      onChanged();
    } catch {
      toast.error("Error de red");
    } finally {
      setSaving(false);
    }
  };

  const changeRole = (role: string) => {
    if (role === user.role) return;
    void patch(`/api/admin/users/${user.id}/role`, { role }, "Rol actualizado");
  };

  const toggleLock = () => {
    const next = user.status === "LOCKED" ? "ACTIVE" : "LOCKED";
    void patch(
      `/api/admin/users/${user.id}/status`,
      { status: next },
      next === "LOCKED" ? "Usuario bloqueado" : "Usuario desbloqueado"
    );
  };

  const onStepUpVerified = () => {
    const retry = pending;
    setPending(null);
    if (retry) void patch(retry.url, retry.body, retry.success);
  };

  return (
    <div className="flex items-center gap-2">
      <Select value={user.role} onValueChange={changeRole} disabled={saving}>
        <SelectTrigger aria-label={`Rol de ${user.email}`} className="h-8 w-36 text-xs">
          {saving && <RefreshCw className="mr-1 h-3 w-3 animate-spin" aria-hidden />}
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {ROLES.map((r) => (
            <SelectItem key={r} value={r}>
              {r}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="outline" size="sm" disabled={saving}>
            {user.status === "LOCKED" ? "Desbloquear" : "Bloquear"}
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {user.status === "LOCKED" ? "Desbloquear usuario" : "Bloquear usuario"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {user.status === "LOCKED"
                ? `${user.email} podrá volver a iniciar sesión.`
                : `${user.email} perderá su sesión activa en el siguiente request y no podrá iniciar sesión.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={toggleLock}>
              {user.status === "LOCKED" ? "Desbloquear" : "Bloquear"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {pending && (
        <StepUpModal action={pending.action} onVerified={onStepUpVerified} />
      )}
    </div>
  );
}
