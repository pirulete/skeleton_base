import { validateAdmin } from "@/lib/auth/admin-guard";
import { listRubrics } from "@/lib/db/queries/rubric";
import { isUuidParam } from "@/lib/validations/rubric";
import { RubricList } from "@/components/admin/rubrics/rubric-list";
import { RubricMatrixEditor } from "@/components/admin/rubrics/rubric-matrix-editor";

type SearchParams = Promise<{ r?: string }>;

/**
 * /admin/rubrics — gestión de rúbricas (capability `rubrics.manage`).
 * Server component: guard + fetch inicial con SQL real. La selección vive en
 * `?r={id}` (sin estado compartido entre client components); el panel de la
 * matriz se monta como client con fetch propio y `key` (A12).
 */
export default async function AdminRubricsPage({ searchParams }: { searchParams: SearchParams }) {
  await validateAdmin("rubrics.manage");
  const { r: selectedId } = await searchParams;
  const selected = selectedId && isUuidParam(selectedId) ? selectedId : undefined;
  const { rubrics, total } = await listRubrics({ limit: 50 });

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 md:px-6">
      <div>
        <h1 className="text-2xl font-bold">Rúbricas</h1>
        <p className="text-sm text-muted-foreground">
          Matrices de criterios × 4 niveles · solo se archivan (las evaluaciones las referencian)
        </p>
      </div>

      <div className={selected ? "grid gap-6 xl:grid-cols-2" : "grid gap-6"}>
        <RubricList initialRubrics={rubrics} initialTotal={total} selectedId={selected} />
        {selected && <RubricMatrixEditor key={selected} rubricId={selected} />}
      </div>
    </div>
  );
}
