"use client";

import { useState, type FormEvent } from "react";
import { Eye, EyeOff, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useStepUp } from "@/hooks/useStepUp";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { useLocale } from "@/lib/i18n/locale-context";

/**
 * Modal de step-up re-auth (Fase N, F3): el caller (user-actions) mapea el
 * 403 STEP_UP_REQUIRED de un PATCH sensible a este modal y, tras verificar,
 * reintenta la MISMA acción vía `onVerified`. No dismissible (sin X, sin
 * ESC/overlay): sin verificar no hay forma de continuar.
 */
export function StepUpModal({
  action,
  onVerified,
}: {
  action: string;
  onVerified: () => void;
}) {
  const t = getDictionary(useLocale()).auth.stepUp;
  const [open, setOpen] = useState(true);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const { verify, isVerifying, error } = useStepUp();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const ok = await verify(password, action);
    if (ok) {
      setOpen(false);
      onVerified();
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (next) setOpen(true); }}>
      <DialogContent showCloseButton={false}>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t.title}</DialogTitle>
            <DialogDescription>{t.description}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="step-up-password">{t.passwordLabel}</Label>
            <div className="flex gap-2">
              <Input
                id="step-up-password"
                type={showPassword ? "text" : "password"}
                value={password}
                disabled={isVerifying}
                autoComplete="current-password"
                onChange={(e) => setPassword(e.target.value)}
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label={showPassword ? t.hidePassword : t.showPassword}
                disabled={isVerifying}
                onClick={() => setShowPassword((v) => !v)}
              >
                {showPassword ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
              </Button>
            </div>
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="submit" disabled={isVerifying || !password}>
              {isVerifying && <RefreshCw className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
              {isVerifying ? t.verifying : t.verify}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
