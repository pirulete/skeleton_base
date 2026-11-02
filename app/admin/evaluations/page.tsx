import { validateAdmin } from "@/lib/auth/admin-guard";
import { listEvaluations } from "@/lib/db/queries/evaluations";
import { listRubrics } from "@/lib/db/queries/rubric";
import { listUsers } from "@/lib/db/queries/users";
import { isUuidParam } from "@/lib/validations/rubric";
import { EvaluationsTable, type Option } from "@/components/admin/evaluations/evaluations-table";
import { EvaluationScorer } from "@/components/admin/evaluations/evaluation-scorer";

type SearchParams = Promise<{ e?: string }>;

/** Etiqueta del selector de sujetos: nombre + email (nombres repetidos en tests). */
function subjectLabel(user: { firstName: string | null; lastName: string | null; email: string }): string {
  const display = [user.firstName, user.lastName].filter(Boolean).join(" ");
  return display ? `${display} · ${user.email}` : user.email;
}

/**
 * /admin/evaluations — evaluaciones versionadas (capability `rubrics.manage`).
 * Server component: guard + fetch inicial (lista + sujetos ACTIVE + rúbricas
 * active — el selector usa `listUsers`, 0 endpoints nuevos, §5). La selección
 * vive en `?e={id}`; el scorer se monta con `key` (A12) y trae su detalle.
 */
export default async function AdminEvaluationsPage({ searchParams }: { searchParams: SearchParams }) {
  await validateAdmin("rubrics.manage");
  const { e: selectedId } = await searchParams;
  const selected = selectedId && isUuidParam(selectedId) ? selectedId : undefined;

  const [{ evaluations, total }, { users }, { rubrics }] = await Promise.all([
    listEvaluations({ limit: 50 }),
    listUsers({ status: "ACTIVE", limit: 100 }),
    listRubrics({ status: "active", limit: 100 }),
  ]);

  const subjects: Option[] = users.map((u) => ({ id: u.id, name: subjectLabel(u) }));
  const rubricOptions: Option[] = rubrics.map((r) => ({ id: r.id, name: r.title }));

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 md:px-6">
      <div>
        <h1 className="text-2xl font-bold">Evaluaciones</h1>
        <p className="text-sm text-muted-foreground">
          Draft → puntuar → publicar versionado · export PDF de las publicadas
        </p>
      </div>

      <div className={selected ? "grid gap-6 xl:grid-cols-2" : "grid gap-6"}>
        <EvaluationsTable
          initialEvaluations={evaluations}
          initialTotal={total}
          subjects={subjects}
          rubrics={rubricOptions}
          selectedId={selected}
        />
        {selected && <EvaluationScorer key={selected} evaluationId={selected} />}
      </div>
    </div>
  );
}
