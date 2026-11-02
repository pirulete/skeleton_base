import { index, pgSchema, text, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { contactStatusEnum } from "./schema";

/**
 * Factory de tablas de dominio por tenant (Fase P — change 2026-11-01-multitenancy).
 *
 * Cada tenant vive en su propio schema Postgres (`pgSchema(slug)`); el enum
 * `contact_status` y las FKs futuras a `public.users` se declaran SIN calificar
 * y se resuelven por search_path `"<slug>", public` (ver `withTenant` /
 * `scripts/provision-tenant.ts`).
 *
 * `app_template` es el template de provisión: `db:generate` emite
 * `CREATE TABLE "app_template"."contact_messages"` (+ índice) en la migración
 * 0010 y `scripts/provision-tenant.ts` clona esos statements reemplazando
 * `"app_template"` por el slug del tenant.
 *
 * Regla anti-drift (R4/AC-6): en toda migración que toque una tabla
 * tenant-domain, actualizar AMBOS `schema.ts` y `tenant-schema.ts`
 * (test de paridad: tests/unit/tenant-schema.test.ts).
 */
export function tenantSchema(slug: string) {
  const s = pgSchema(slug);

  // Shape idéntico a `contactMessages` de schema.ts (paridad AC-6):
  // sin FK (visitantes anónimos), enum compartido sin calificar.
  const contactMessages = s.table("contact_messages", {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 200 }).notNull(),
    email: varchar("email", { length: 255 }).notNull(),
    message: text("message").notNull(),
    status: contactStatusEnum("status").notNull().default("new"),
    notes: text("notes"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  }, (t) => [
    index("contact_messages_status_created_idx").on(t.status, t.createdAt),
  ]);

  return { contactMessages };
}

/** Template de provisión: schema `app_template` (nunca es un slug de tenant válido). */
export const app_template = tenantSchema("app_template");

// drizzle-kit solo detecta tablas exportadas como valores directos (no objetos
// anidados): este export de nivel superior expone la tabla del template para
// que `db:generate` emita su DDL calificado por schema.
export const contactMessagesTemplate = app_template.contactMessages;

