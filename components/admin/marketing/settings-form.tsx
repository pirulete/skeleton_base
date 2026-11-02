"use client";

/**
 * Config global del sitio: siteName, logo y links de navegación (nav/footer).
 * Se persiste como marketing_settings (key → jsonb) vía la API admin.
 */
import { useState } from "react";
import { toast } from "sonner";
import { Save, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { parseAdminError, useAdminFetch } from "@/hooks/use-admin-fetch";

type NavLink = { label: string; href: string };

type SettingsFormState = {
  siteName: string;
  logo: string;
  navLinks: NavLink[];
  footerLinks: NavLink[];
  // Domain settings (Fase E) — snake_case = keys de marketing_settings (save() intacto).
  contact_email: string;
  gtm_id: string;
  maintenance_mode: boolean;
  // Branding del export PDF (Fase R2, ND-2) — snake_case = keys de marketing_settings.
  brand_color: string;
  brand_logo_url: string;
};

const EMPTY: SettingsFormState = {
  siteName: "",
  logo: "",
  navLinks: [],
  footerLinks: [],
  contact_email: "",
  gtm_id: "",
  maintenance_mode: false,
  brand_color: "",
  brand_logo_url: "",
};

export function SettingsForm() {
  const { data, loading, reload } = useAdminFetch<{ settings: Record<string, unknown> }>("/api/admin/marketing/settings");
  const [form, setForm] = useState<SettingsFormState>(EMPTY);
  const [hydrated, setHydrated] = useState(false);
  const [busy, setBusy] = useState(false);

  // Hidrata el form una sola vez cuando llegan los datos del servidor.
  if (!hydrated && data) {
    setHydrated(true);
    const s = data.settings ?? {};
    setForm({
      siteName: typeof s.siteName === "string" ? s.siteName : "",
      logo: typeof s.logo === "string" ? s.logo : "",
      navLinks: Array.isArray(s.navLinks) ? (s.navLinks as NavLink[]) : [],
      footerLinks: Array.isArray(s.footerLinks) ? (s.footerLinks as NavLink[]) : [],
      contact_email: typeof s.contact_email === "string" ? s.contact_email : "",
      gtm_id: typeof s.gtm_id === "string" ? s.gtm_id : "",
      maintenance_mode: s.maintenance_mode === true,
      brand_color: typeof s.brand_color === "string" ? s.brand_color : "",
      brand_logo_url: typeof s.brand_logo_url === "string" ? s.brand_logo_url : "",
    });
  }

  const save = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/marketing/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings: form }),
      });
      if (!res.ok) throw new Error(await parseAdminError(res));
      toast.success("Configuración guardada");
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error al guardar");
    } finally {
      setBusy(false);
    }
  };

  const updateLink = (key: "navLinks" | "footerLinks", index: number, patch: Partial<NavLink>) => {
    setForm((f) => ({
      ...f,
      [key]: f[key].map((link, i) => (i === index ? { ...link, ...patch } : link)),
    }));
  };

  // Swatch del color de marca: hex válido → él; si no → el default (mismo
  // criterio que resolveBrandColor, sin importar lib server-only acá).
  const brandSwatch = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(form.brand_color.trim())
    ? form.brand_color.trim()
    : "#3b82f6";

  if (loading) {
    return <div className="space-y-3" aria-busy="true">
      {[0, 1].map((i) => <div key={i} className="h-24 animate-pulse rounded-md bg-muted" />)}
    </div>;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Settings</h1>
        <Button onClick={save} disabled={busy}>
          <Save className="h-4 w-4" /> {busy ? "Guardando…" : "Guardar"}
        </Button>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Identidad del sitio</CardTitle></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="set-name">Nombre del sitio</Label>
            <Input
              id="set-name"
              value={form.siteName}
              onChange={(e) => setForm({ ...form, siteName: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="set-logo">Logo (URL http(s))</Label>
            <Input
              id="set-logo"
              value={form.logo}
              onChange={(e) => setForm({ ...form, logo: e.target.value })}
              placeholder="https://…"
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Dominio y analítica</CardTitle></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="set-contact">Email de contacto</Label>
            <Input
              id="set-contact"
              type="email"
              value={form.contact_email}
              onChange={(e) => setForm({ ...form, contact_email: e.target.value })}
              placeholder="contacto@dominio.com"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="set-gtm">Google Tag Manager ID</Label>
            <Input
              id="set-gtm"
              value={form.gtm_id}
              onChange={(e) => setForm({ ...form, gtm_id: e.target.value })}
              placeholder="GTM-XXXXXXX"
            />
          </div>
          <div className="flex items-center justify-between gap-4 rounded-md border p-3 md:col-span-2">
            <div className="space-y-0.5">
              <Label htmlFor="set-maintenance">Modo mantenimiento</Label>
              <p className="text-xs text-muted-foreground">
                El modo mantenimiento se activará en una versión posterior (v0.3).
              </p>
            </div>
            <Switch
              id="set-maintenance"
              checked={form.maintenance_mode}
              onCheckedChange={(checked) => setForm({ ...form, maintenance_mode: checked })}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Branding de evaluaciones (PDF)</CardTitle></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="set-brand-color">Color de marca</Label>
            <div className="flex items-center gap-2">
              <span
                aria-hidden
                className="h-8 w-8 shrink-0 rounded-md border"
                style={{ backgroundColor: brandSwatch }}
              />
              <Input
                id="set-brand-color"
                value={form.brand_color}
                onChange={(e) => setForm({ ...form, brand_color: e.target.value })}
                placeholder="#3b82f6"
              />
            </div>
            <p className="text-xs text-muted-foreground">Hex #rgb o #rrggbb · vacío = #3b82f6</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="set-brand-logo">Logo del PDF (URL http(s))</Label>
            <Input
              id="set-brand-logo"
              value={form.brand_logo_url}
              onChange={(e) => setForm({ ...form, brand_logo_url: e.target.value })}
              placeholder="https://…"
            />
            <p className="text-xs text-muted-foreground">
              Vacío = monograma con el color de marca (los SVG no se rasterizan).
            </p>
          </div>
        </CardContent>
      </Card>

      {(["navLinks", "footerLinks"] as const).map((key) => (
        <Card key={key}>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">{key === "navLinks" ? "Links de navegación" : "Links del footer"}</CardTitle>
              <Button size="sm" variant="outline" onClick={() => setForm({ ...form, [key]: [...form[key], { label: "", href: "" }] })}>
                <Plus className="h-4 w-4" /> Agregar
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {form[key].length === 0 ? (
              <p className="text-sm text-muted-foreground">Sin links.</p>
            ) : (
              form[key].map((link, i) => (
                <div key={i} className="flex gap-2">
                  <Input
                    value={link.label}
                    placeholder="Label"
                    onChange={(e) => updateLink(key, i, { label: e.target.value })}
                    aria-label={`Label del link ${i + 1}`}
                  />
                  <Input
                    value={link.href}
                    placeholder="/ruta"
                    onChange={(e) => updateLink(key, i, { href: e.target.value })}
                    aria-label={`Href del link ${i + 1}`}
                  />
                  <Button
                    variant="ghost" size="icon" aria-label={`Quitar link ${i + 1}`}
                    onClick={() => setForm({ ...form, [key]: form[key].filter((_, j) => j !== i) })}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
