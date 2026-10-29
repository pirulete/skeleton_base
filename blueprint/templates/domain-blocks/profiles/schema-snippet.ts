// ---------------------------------------------------------------------------
// Domain block: profile_grid (inyectado por init-project --domain-block profiles)
// Tabla de dominio del bloque Profile Grid. Renombra "domain_profiles" y sus
// columnas al dominio real de tu proyecto (ver README.md de esta plantilla).
// El valor 'profile_grid' del enum marketing_block_type se agrega por separado
// (op schema-enum de anchors.json) para que drizzle-kit emita solo ADD VALUE.
// ---------------------------------------------------------------------------

export const domainProfiles = pgTable("domain_profiles", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 120 }).notNull(),
  role: varchar("role", { length: 120 }),
  headline: varchar("headline", { length: 300 }),
  avatarUrl: varchar("avatar_url", { length: 500 }),
  sortOrder: integer("sort_order").notNull().default(0),
  published: boolean("published").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  index("domain_profiles_published_sort_idx").on(table.published, table.sortOrder),
]);

export type DomainProfile = typeof domainProfiles.$inferSelect;
export type NewDomainProfile = typeof domainProfiles.$inferInsert;
