"use client";

/**
 * Stack Builder del editor de página: Tabs Editar | Preview.
 * Editar: campos SEO de la página + SectionStack (DnD + config).
 * Preview: iframe same-origin a /preview/{id} (estado persistido en DB)
 * con badge "Borrador" en la chrome del editor (D4 — paridad total del iframe).
 * Fase J: banner "Publicar/Descartar borrador" para páginas published con draft activo.
 */
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, ExternalLink, Save } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiError } from "@/lib/marketing/api-error";
import { publicHref } from "@/lib/marketing/public-href";
import { SectionStack, type SectionRow } from "./section-stack";

export type PageEditorProps = {
  page: {
    id: string;
    slug: string;
    title: string;
    seoTitle: string | null;
    seoDescription: string | null;
    status: "draft" | "published";
  };
  sections: SectionRow[];
  /** Borrador activo (Fase J). Aditivo/opcional para retrocompat con callers existentes. */
  hasDraft?: boolean;
};

export function PageEditor({ page: initial, sections: initialSections, hasDraft: initialHasDraft = false }: PageEditorProps) {
  const router = useRouter();
  const [page, setPage] = useState(initial);
  const [sections, setSections] = useState<SectionRow[]>(initialSections);
  // Último estado confirmado por la API: solo avanza con cambios persistidos (D5).
  const [syncedSections, setSyncedSections] = useState<SectionRow[]>(initialSections);
  const [previewVersion, setPreviewVersion] = useState(0);
  const [saving, setSaving] = useState(false);
  // Fase J: borrador activo de una página published (banner Publicar/Descartar).
  const [hasDraft, setHasDraft] = useState(initialHasDraft);
  const [draftBusy, setDraftBusy] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);

  const isDirty = JSON.stringify(sections) !== JSON.stringify(syncedSections);

  const handleSectionsChange = (next: SectionRow[], opts?: { persisted?: boolean }) => {
    setSections(next);
    if (opts?.persisted !== false) {
      setSyncedSections(next);
      setPreviewVersion(Date.now());
      // Toda persist sobre página published cae en el borrador (auto-init) → reflejarlo.
      if (page.status === "published") setHasDraft(true);
    }
  };

  const savePage = async (status?: "draft" | "published") => {
    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        title: page.title,
        slug: page.slug,
        seoTitle: page.seoTitle || undefined,
        seoDescription: page.seoDescription || undefined,
      };
      if (status) body.status = status;
      const res = await fetch(`/api/admin/marketing/pages/${page.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await apiError(res));
      const data = await res.json();
      setPage(data.page);
      setPreviewVersion(Date.now()); // título/slug/estado cambiaron → refetch del iframe
      if (status) {
        toast.success(status === "published" ? "Página publicada" : "Página despublicada");
        router.refresh();
      } else {
        toast.success("Cambios guardados");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error al guardar");
    } finally {
      setSaving(false);
    }
  };

  const publishDraft = async () => {
    setDraftBusy(true);
    try {
      const res = await fetch(`/api/admin/marketing/pages/${page.id}/draft/publish`, { method: "POST" });
      if (!res.ok) throw new Error(await apiError(res));
      setHasDraft(false);
      setPreviewVersion(Date.now()); // el preview ahora muestra el estado live
      toast.success("Borrador publicado");
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error al publicar el borrador");
    } finally {
      setDraftBusy(false);
    }
  };

  const discardDraft = async () => {
    setDraftBusy(true);
    try {
      const res = await fetch(`/api/admin/marketing/pages/${page.id}/draft/discard`, { method: "POST" });
      if (!res.ok) throw new Error(await apiError(res));
      setHasDraft(false);
      setDiscardOpen(false);
      setPreviewVersion(Date.now());
      toast.success("Borrador descartado");
      router.refresh(); // el server re-swappea las secciones a las filas live
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error al descartar el borrador");
    } finally {
      setDraftBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" asChild>
            <Link href="/admin/marketing/pages"><ArrowLeft className="h-4 w-4" /> Volver</Link>
          </Button>
          <h1 className="text-2xl font-semibold">Editar página</h1>
          <Badge variant={page.status === "published" ? "default" : "secondary"}>{page.status}</Badge>
        </div>
        <div className="flex gap-2">
          {page.status === "published" && (
            <Button variant="outline" size="sm" asChild>
              <Link href={publicHref(page)} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="h-4 w-4" /> Ver página
              </Link>
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => savePage()} disabled={saving}>
            <Save className="h-4 w-4" /> Guardar
          </Button>
          <Button
            size="sm"
            onClick={() => savePage(page.status === "published" ? "draft" : "published")}
            disabled={saving}
          >
            {page.status === "published" ? "Despublicar" : "Publicar"}
          </Button>
        </div>
      </div>

      {hasDraft && page.status === "published" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3">
          <p className="text-sm text-amber-600 dark:text-amber-400">
            Tienes un borrador sin publicar — los cambios no se ven en la página pública.
          </p>
          <div className="flex gap-2">
            <Button size="sm" onClick={publishDraft} disabled={draftBusy}>
              Publicar borrador
            </Button>
            <Button size="sm" variant="outline" onClick={() => setDiscardOpen(true)} disabled={draftBusy}>
              Descartar
            </Button>
          </div>
        </div>
      )}

      <Tabs defaultValue="edit">
        <TabsList>
          <TabsTrigger value="edit">Editar</TabsTrigger>
          <TabsTrigger value="preview">Preview</TabsTrigger>
        </TabsList>

        <TabsContent value="edit" className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="text-base">SEO y metadatos</CardTitle></CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="pg-title">Título</Label>
                <Input id="pg-title" value={page.title} onChange={(e) => setPage({ ...page, title: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pg-slug">Slug</Label>
                <Input id="pg-slug" value={page.slug} onChange={(e) => setPage({ ...page, slug: e.target.value.toLowerCase() })} />
              </div>
              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="pg-seo-title">SEO title</Label>
                <Input id="pg-seo-title" value={page.seoTitle ?? ""} onChange={(e) => setPage({ ...page, seoTitle: e.target.value })} />
              </div>
              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="pg-seo-desc">SEO description</Label>
                <Textarea id="pg-seo-desc" rows={2} value={page.seoDescription ?? ""} onChange={(e) => setPage({ ...page, seoDescription: e.target.value })} />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-6">
              <SectionStack pageId={page.id} pageSlug={page.slug} sections={sections} onSectionsChange={handleSectionsChange} />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="preview" className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold">Vista temporal</h2>
            {page.status === "draft" && <Badge variant="secondary">Borrador</Badge>}
            <Button variant="ghost" size="sm" asChild>
              <Link href={`/preview/${page.id}`} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="h-4 w-4" /> Abrir en pestaña
              </Link>
            </Button>
          </div>
          {isDirty && (
            <p role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-600 dark:text-amber-400">
              Tienes cambios sin guardar — la vista temporal muestra lo último guardado. Guarda para actualizar.
            </p>
          )}
          <PreviewFrame src={`/preview/${page.id}?v=${previewVersion}`} />
          <p className="text-sm text-muted-foreground">
            Vista temporal con lo último guardado (borrador o publicado), renderizada con los
            componentes reales del sitio. Los cambios sin guardar no aparecen — guarda para verlos.
          </p>
        </TabsContent>
      </Tabs>

      <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Descartar el borrador?</AlertDialogTitle>
            <AlertDialogDescription>
              Se perderán los cambios sin publicar de «{page.title}» y la página pública
              mantendrá su versión actual. Esta acción no se puede deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={draftBusy}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => void discardDraft()} disabled={draftBusy} className="bg-destructive text-white hover:bg-destructive/90">
              Descartar borrador
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

const VIEWPORTS = { desktop: 1440, tablet: 834, mobile: 390 } as const;
type ViewportKey = keyof typeof VIEWPORTS;

/** Iframe 1440 escalado al ancho del contenedor (patrón latampay): ResizeObserver + transform. */
function PreviewFrame({ src }: { src: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState<ViewportKey>("desktop");
  const [containerWidth, setContainerWidth] = useState(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = (w: number) => {
      if (w > 0) setContainerWidth(w);
    };
    measure(el.getBoundingClientRect().width);
    const ro = new ResizeObserver((entries) => measure(entries[0]?.contentRect.width ?? 0));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const width = VIEWPORTS[viewport];
  const scale = containerWidth > 0 ? containerWidth / width : 0;

  return (
    <div className="space-y-2">
      <div className="flex gap-1" role="group" aria-label="Tamaño de vista previa">
        {(Object.keys(VIEWPORTS) as ViewportKey[]).map((key) => (
          <Button
            key={key}
            variant={viewport === key ? "default" : "outline"}
            size="sm"
            onClick={() => setViewport(key)}
          >
            {key === "desktop" ? "Escritorio" : key === "tablet" ? "Tablet" : "Móvil"}
          </Button>
        ))}
      </div>
      <div ref={containerRef} className="h-[600px] overflow-hidden rounded-lg border bg-muted/20">
        {scale > 0 && (
          <iframe
            title="Vista temporal de la página"
            src={src}
            width={width}
            height={Math.round(600 / scale)}
            className="border-0 bg-white"
            style={{ transform: `scale(${scale})`, transformOrigin: "top left" }}
          />
        )}
      </div>
    </div>
  );
}
