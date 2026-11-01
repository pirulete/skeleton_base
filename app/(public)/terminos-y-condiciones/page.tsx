import Link from "next/link";
import { auth } from "@/auth";
import { getCurrentTermsVersion } from "@/lib/db/queries/terms";
import { TermsAcceptanceModal } from "@/components/auth/terms-acceptance-modal";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { localizePath } from "@/lib/i18n/paths";
import { getLocale } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

/**
 * /terminos-y-condiciones — versión vigente (ES-only por diseño: el contenido
 * de términos es copy legal en español; el chrome usa el dictionary). Si la
 * sesión tiene el claim `requiresTermsAcceptance` (Fase N, D6) renderiza el
 * modal FORZADO: el usuario aterriza aquí vía redirect de layouts o
 * postLoginPath y no puede salir sin aceptar. Sin versión publicada ⇒ estado
 * vacío con link a `/`. El slug está en RESERVED_SLUGS (defensivo, las rutas
 * estáticas de Next ganan a `/[slug]`).
 */
export default async function TermsPage() {
  const locale = await getLocale();
  const t = getDictionary(locale);
  const [version, session] = await Promise.all([
    getCurrentTermsVersion().catch(() => null),
    auth(),
  ]);

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-12">
      <h1 className="text-3xl font-bold">{t.terms.title}</h1>
      {version ? (
        <>
          <p className="text-sm text-muted-foreground">
            {t.terms.version.replace("{number}", String(version.versionNumber))}
            {version.publishedAt
              ? ` — ${t.terms.publishedAt.replace(
                  "{date}",
                  new Date(version.publishedAt).toLocaleDateString("es-ES")
                )}`
              : ""}
          </p>
          <article className="whitespace-pre-wrap text-sm leading-6">
            {version.content}
          </article>
        </>
      ) : (
        <div className="space-y-2">
          <p className="text-sm font-medium">{t.terms.emptyTitle}</p>
          <p className="text-sm text-muted-foreground">{t.terms.emptyHint}</p>
          <Link href={localizePath("/", locale)} className="text-sm underline">
            {t.terms.backHome}
          </Link>
        </div>
      )}
      {version && session?.user?.requiresTermsAcceptance === true && (
        <TermsAcceptanceModal
          termsVersionId={version.id}
          versionNumber={version.versionNumber}
          content={version.content}
        />
      )}
    </main>
  );
}
