import { notFound } from "next/navigation";
import { getPageById, hasDraft, listDraftSections } from "@/lib/db/queries/marketing";
import { listSectionsByPage } from "@/lib/db/queries/marketing";
import { PageEditor } from "@/components/admin/marketing/page-editor";

export default async function EditMarketingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const page = await getPageById(id);
  if (!page) notFound();

  // O2: con borrador activo el editor trabaja sobre las filas DRAFT (mismo
  // contrato que GET /pages/[id] y /preview/[id]); sin borrador, las live.
  const draftActive = await hasDraft(id);
  const sections = draftActive ? await listDraftSections(id) : await listSectionsByPage(id);

  return (
    <PageEditor
      page={{
        id: page.id,
        slug: page.slug,
        title: page.title,
        seoTitle: page.seoTitle,
        seoDescription: page.seoDescription,
        status: page.status,
      }}
      sections={sections.map((s) => ({
        id: s.id,
        blockType: s.blockType,
        config: s.config as Record<string, unknown>,
        sortOrder: s.sortOrder,
      }))}
      hasDraft={draftActive}
    />
  );
}
