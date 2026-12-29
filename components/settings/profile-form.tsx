"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { updateProfileSchema } from "@/lib/auth/schemas"

type ProfileValues = {
  firstName: string;
  lastName: string;
  phone: string;
};

type FieldErrors = Partial<Record<keyof ProfileValues, string>>;

/**
 * Form de edición de perfil (punto 2 de la hoja de ruta 2026-12-28).
 * Consume el endpoint EXISTENTE `PUT /api/user/profile` (Zod
 * `updateProfileSchema`: firstName/lastName con nameSchema, phone ≥7) — sin
 * endpoints nuevos.
 *
 * Decisión de contrato: `phone` vacío se OMITE del payload (el schema no
 * acepta null → no se puede vaciar el teléfono desde aquí; queda sin cambio).
 * `firstName`/`lastName` vacíos fallan la validación client-side con el
 * mensaje del schema (min 2).
 */
export function ProfileForm({
  initial,
  canEdit,
}: {
  initial: ProfileValues;
  /** false mientras el usuario sea TEMPORARY (convención: ver protected-routes). */
  canEdit: boolean;
}) {
  const router = useRouter();
  const [values, setValues] = React.useState<ProfileValues>(initial);
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  function setField(field: keyof ProfileValues, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const candidate = {
      firstName: values.firstName.trim(),
      lastName: values.lastName.trim(),
      // phone vacío → omitido (sin cambios); el schema no admite null.
      ...(values.phone.trim() ? { phone: values.phone.trim() } : {}),
    };
    const parsed = updateProfileSchema.safeParse(candidate);
    if (!parsed.success) {
      const next: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof ProfileValues | undefined;
        if (key && !next[key]) next[key] = issue.message;
      }
      setErrors(next);
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/user/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        details?: Array<{ path?: Array<string>; message?: string }>;
      };

      if (res.ok) {
        toast.success("Perfil actualizado");
        router.refresh(); // el server relee el usuario y repinta la página
        return;
      }

      if (res.status === 400 && Array.isArray(body.details)) {
        const next: FieldErrors = {};
        for (const issue of body.details) {
          const key = issue.path?.[0] as keyof ProfileValues | undefined;
          if (key && !next[key]) next[key] = issue.message ?? "Dato inválido";
        }
        setErrors(next);
        setFormError(null);
        return;
      }
      setFormError(body.error ?? "No se pudo guardar el perfil");
    } catch {
      setFormError("Error de red — intenta nuevamente");
    } finally {
      setSaving(false);
    }
  }

  if (!canEdit) {
    return (
      <p className="text-sm text-muted-foreground">
        Verifica tu email para poder editar tu perfil.
      </p>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="profile-firstName">Nombre</Label>
          <Input
            id="profile-firstName"
            value={values.firstName}
            onChange={(e) => setField("firstName", e.target.value)}
            maxLength={50}
            autoComplete="given-name"
            aria-invalid={Boolean(errors.firstName)}
          />
          {errors.firstName && (
            <p className="text-sm text-destructive" role="alert">
              {errors.firstName}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="profile-lastName">Apellidos</Label>
          <Input
            id="profile-lastName"
            value={values.lastName}
            onChange={(e) => setField("lastName", e.target.value)}
            maxLength={50}
            autoComplete="family-name"
            aria-invalid={Boolean(errors.lastName)}
          />
          {errors.lastName && (
            <p className="text-sm text-destructive" role="alert">
              {errors.lastName}
            </p>
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="profile-phone">Teléfono (opcional)</Label>
        <Input
          id="profile-phone"
          value={values.phone}
          onChange={(e) => setField("phone", e.target.value)}
          maxLength={30}
          inputMode="tel"
          autoComplete="tel"
          aria-invalid={Boolean(errors.phone)}
        />
        {errors.phone && (
          <p className="text-sm text-destructive" role="alert">
            {errors.phone}
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          Dejarlo vacío mantiene el teléfono actual.
        </p>
      </div>

      {formError && (
        <p className="text-sm text-destructive" role="alert">
          {formError}
        </p>
      )}

      <Button type="submit" disabled={saving}>
        {saving ? "Guardando…" : "Guardar cambios"}
      </Button>
    </form>
  );
}
