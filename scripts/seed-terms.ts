/**
 * Seed idempotente de Términos y Condiciones (Fase N, D12).
 * - Si ya existe versión vigente ⇒ "skip" + exit 0.
 * - Else: primer SUPER_ADMIN activo → createTermsVersion + publishTermsVersion.
 * - Sin SUPER_ADMIN activo ⇒ warn + exit 0 (nunca aborta CI).
 * Manual/ops: NO corre en build ni en hooks.
 *
 * Uso: DATABASE_URL="..." pnpm run seed:terms
 */
import "dotenv/config";
import { createTermsVersion, getCurrentTermsVersion, publishTermsVersion } from "@/lib/db/queries/terms";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { and, eq } from "drizzle-orm";

const SUMMARY =
  "Condiciones de uso del sitio: acceso a cuentas, contenido propio y tratamiento de datos.";

const CONTENT = `Última actualización: 2026-11-01

1. Objeto
Estos Términos y Condiciones regulan el acceso y uso del sitio, incluidas las áreas autenticadas y el back-office. Al crear una cuenta o aceptar esta versión, el usuario se compromete a cumplirlos.

2. Cuenta y acceso
El usuario es responsable de mantener la confidencialidad de sus credenciales. La cuenta es personal e intransferible. Podemos restringir o suspender el acceso por incumplimiento de estos términos.

3. Uso permitido
El contenido publicado en el sitio (textos, imágenes, catálogo) es responsabilidad del titular del sitio. El usuario se compromete a no emplear el servicio para actividades ilícitas o que afecten a terceros.

4. Datos personales
Los datos facilitados (email, nombre, mensajes de contacto) se tratan para operar el servicio, verificar la cuenta y atender consultas. El usuario puede solicitar acceso o supresión escribiendo al email de contacto del sitio.

5. Modificaciones
Podemos actualizar estos términos publicando una nueva versión. Los usuarios activos deberán aceptarla de nuevo para continuar usando el área privada.

6. Contacto
Para cualquier consulta relacionada con estos términos, utiliza el formulario de contacto del sitio.`;

async function seed() {
  console.log("🌱 Seed Términos y Condiciones…");

  const current = await getCurrentTermsVersion();
  if (current) {
    console.log(`[seed:terms] skip — ya existe versión vigente (v${current.versionNumber})`);
    process.exit(0);
  }

  const admin = await db.query.users.findFirst({
    where: and(eq(users.role, "SUPER_ADMIN"), eq(users.status, "ACTIVE")),
  });
  if (!admin) {
    console.warn("[seed:terms] sin SUPER_ADMIN activo — nada que sembrar (exit 0)");
    process.exit(0);
  }

  const version = await createTermsVersion({
    title: "Términos y Condiciones",
    content: CONTENT,
    summary: SUMMARY,
    isBlocking: 1,
    createdBy: admin.id,
  });
  const published = await publishTermsVersion(version.id);

  console.log(
    `✅ [seed:terms] v${published?.versionNumber ?? version.versionNumber} creada y publicada`
  );
  process.exit(0);
}

seed().catch((error) => {
  console.error("[seed:terms] error:", error);
  process.exit(1);
});
