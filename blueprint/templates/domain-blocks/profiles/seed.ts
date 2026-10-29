/**
 * Seed idempotente para domain_profiles: inserta 3 filas de ejemplo solo si
 * la tabla está vacía (count-guard). Nunca aborta: si la tabla no existe
 * (¿corriste db:migrate?), avisa y sale con exit 0.
 * Uso: npx tsx scripts/seed-domain-profiles.ts
 */
import { count } from "drizzle-orm";

import { db } from "@/lib/db";
import { domainProfiles } from "@/lib/db/schema";

// Filas obviamente de ejemplo — reemplázalas por tu dominio real.
const SEED_ROWS = [
  { name: "Ada Lovelace", role: "Fundadora", headline: "Pionera de la computación", sortOrder: 1 },
  { name: "Grace Hopper", role: "Ingeniera", headline: "Inventora del primer compilador", sortOrder: 2 },
  { name: "Alan Turing", role: "Matemático", headline: "Fundador de la informática moderna", sortOrder: 3 },
];

async function main() {
  try {
    const [row] = await db.select({ value: count() }).from(domainProfiles);
    if (row && row.value > 0) {
      console.log(`domain_profiles ya tiene ${row.value} filas — seed omitido.`);
      return;
    }
    await db
      .insert(domainProfiles)
      .values(SEED_ROWS.map((profile) => ({ ...profile, published: true })));
    console.log(`✅ ${SEED_ROWS.length} perfiles de ejemplo insertados.`);
  } catch (err) {
    console.warn(
      `⚠️  Seed omitido (${err instanceof Error ? err.message : String(err)}). ¿Corriste pnpm run db:migrate?`
    );
  }
}

main().finally(() => process.exit(0));
