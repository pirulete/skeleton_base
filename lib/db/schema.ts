import { pgTable, text, timestamp, uuid, varchar, json, jsonb, integer, numeric, boolean, pgEnum, index, uniqueIndex, doublePrecision } from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";

// Nota: 'SUPER_ADMIN' y 'EDITOR' se agregaron al FINAL para que drizzle-kit
// emita solo ALTER TYPE ... ADD VALUE (orden del enum estable) sin retype.
export const userRoleEnum = pgEnum('user_role', ['USER', 'ADMIN', 'SUPER_ADMIN', 'EDITOR']);

export const marketingStatusEnum = pgEnum('marketing_status', ['draft', 'published']);

export const marketingBlockTypeEnum = pgEnum('marketing_block_type', [
  'hero', 'features_grid', 'pricing', 'testimonials', 'cta_banner', 'faq', 'contact_form', 'stats', 'product_grid', 'blog_list',
  'gallery'
]);

export const userStatusValues = ['TEMPORARY', 'ACTIVE', 'LOCKED'] as const;
export type UserStatus = (typeof userStatusValues)[number];

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  firstName: varchar("first_name", { length: 255 }),
  lastName: varchar("last_name", { length: 255 }),
  phone: varchar("phone", { length: 20 }),
  passwordHash: varchar("password_hash", { length: 255 }).notNull(),
  status: varchar("status", { length: 50 }).notNull().default("TEMPORARY"),
  role: userRoleEnum("role").notNull().default('USER'),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  emailVerifiedAt: timestamp("email_verified_at"),
  avatarUrl: varchar("avatar_url", { length: 500 }),
  lastActivityAt: timestamp("last_activity_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const emailVerifications = pgTable("email_verifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  code: varchar("code", { length: 6 }).notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const sessions = pgTable("sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  token: varchar("token", { length: 255 }).notNull().unique(),
  expiresAt: timestamp("expires_at").notNull(),
  deviceInfo: text("device_info"),
  ipAddress: varchar("ip_address", { length: 45 }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  lastActivityAt: timestamp("last_activity_at").notNull().defaultNow(),
});

// Configuración singleton de sesión (TTL configurable vía DB o env fallback).
// Portado desde StreetMove (auth-sync): el TTL real del access token se lee
// aquí en lugar de hardcodear 15 min en auth.ts.
export const sessionConfig = pgTable("session_config", {
  id: uuid("id").primaryKey().defaultRandom(),
  accessTokenTtl: integer("access_token_ttl").notNull().default(15),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const auditLogs = pgTable("audit_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  actionType: varchar("action_type", { length: 50 }).notNull(),
  entityName: varchar("entity_name", { length: 100 }).notNull(),
  entityId: varchar("entity_id", { length: 100 }).notNull(),
  oldValues: json("old_values"),
  newValues: json("new_values"),
  ipAddress: varchar("ip_address", { length: 45 }),
  userAgent: text("user_agent"),
  metadata: json("metadata"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Marketing CMS (v0.1)
// ---------------------------------------------------------------------------

export const marketingPages = pgTable("marketing_pages", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: varchar("slug", { length: 200 }).notNull().unique(),
  title: varchar("title", { length: 200 }).notNull(),
  seoTitle: varchar("seo_title", { length: 200 }),
  seoDescription: text("seo_description"),
  status: marketingStatusEnum("status").notNull().default('draft'),
  sortOrder: integer("sort_order").notNull().default(0),
  // Borrador versionado por página (change 2026-10-31-drafts-cms, §1.2):
  // estado de PÁGINA, no de filas → "borrador vacío" ≠ "sin borrador"
  // (hasDraft ⇔ draft_started_at IS NOT NULL; evita que borrar todas las
  // secciones del borrador resucite el live).
  draftStartedAt: timestamp("draft_started_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const marketingSections = pgTable("marketing_sections", {
  id: uuid("id").primaryKey().defaultRandom(),
  pageId: uuid("page_id").notNull().references(() => marketingPages.id, { onDelete: "cascade" }),
  blockType: marketingBlockTypeEnum("block_type").notNull(),
  config: jsonb("config").notNull(),
  sortOrder: integer("sort_order").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  index("marketing_sections_page_sort_idx").on(table.pageId, table.sortOrder),
]);

/**
 * Borrador de secciones por página (tabla espejo — technical-design §1.1).
 * Expand-only: NO toca marketing_sections (uuids live estables — invariante
 * preservado para futuro i18n). Las filas copiadas reutilizan el MISMO uuid
 * de la sección live como PK (tablas distintas → sin conflicto) y `sectionId`
 * guarda el vínculo de identidad (null = sección nueva solo-draft).
 * El promote hace UPDATE in-place de las filas live mapeadas → el uuid live
 * nunca cambia.
 */
export const marketingSectionDrafts = pgTable("marketing_section_drafts", {
  id: uuid("id").primaryKey(),                       // copia: MISMO uuid que la sección live; nueva en draft: uuid nuevo
  pageId: uuid("page_id").notNull().references(() => marketingPages.id, { onDelete: "cascade" }),
  sectionId: uuid("section_id").references(() => marketingSections.id, { onDelete: "set null" }), // identidad → live (null = solo-draft)
  blockType: marketingBlockTypeEnum("block_type").notNull(),
  config: jsonb("config").notNull(),
  sortOrder: integer("sort_order").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  index("marketing_section_drafts_page_sort_idx").on(table.pageId, table.sortOrder),
  uniqueIndex("marketing_section_drafts_page_section_idx").on(table.pageId, table.sectionId),
]);

export const marketingPosts = pgTable("marketing_posts", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: varchar("slug", { length: 200 }).notNull().unique(),
  title: varchar("title", { length: 200 }).notNull(),
  excerpt: text("excerpt"),
  content: jsonb("content").notNull(),
  coverImage: varchar("cover_image", { length: 500 }),
  publishedAt: timestamp("published_at"),
  status: marketingStatusEnum("status").notNull().default('draft'),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const marketingCategories = pgTable("marketing_categories", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: varchar("slug", { length: 200 }).notNull().unique(),
  name: varchar("name", { length: 200 }).notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const marketingProducts = pgTable("marketing_products", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: varchar("slug", { length: 200 }).notNull().unique(),
  name: varchar("name", { length: 200 }).notNull(),
  description: text("description"),
  price: numeric("price", { precision: 10, scale: 2 }).notNull(),
  compareAtPrice: numeric("compare_at_price", { precision: 10, scale: 2 }),
  images: jsonb("images"),
  categoryId: uuid("category_id").references(() => marketingCategories.id, { onDelete: "set null" }),
  status: marketingStatusEnum("status").notNull().default('draft'),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  index("marketing_products_category_idx").on(table.categoryId),
]);

export const marketingSettings = pgTable("marketing_settings", {
  key: varchar("key", { length: 100 }).primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const usersRelations = relations(users, ({ many }) => ({
  sessions: many(sessions),
  auditLogs: many(auditLogs),
  termsAcceptances: many(userTermsAcceptance),
  notifications: many(notifications),
  pushSubscriptions: many(pushSubscriptions),
  notificationPreferences: many(notificationPreferences),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, {
    fields: [sessions.userId],
    references: [users.id],
  }),
}));

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  user: one(users, {
    fields: [auditLogs.userId],
    references: [users.id],
  }),
}));

export const marketingPagesRelations = relations(marketingPages, ({ many }) => ({
  sections: many(marketingSections),
  draftSections: many(marketingSectionDrafts),
}));

export const marketingSectionsRelations = relations(marketingSections, ({ one }) => ({
  page: one(marketingPages, {
    fields: [marketingSections.pageId],
    references: [marketingPages.id],
  }),
}));

export const marketingSectionDraftsRelations = relations(marketingSectionDrafts, ({ one }) => ({
  page: one(marketingPages, {
    fields: [marketingSectionDrafts.pageId],
    references: [marketingPages.id],
  }),
  section: one(marketingSections, {
    fields: [marketingSectionDrafts.sectionId],
    references: [marketingSections.id],
  }),
}));

export const marketingCategoriesRelations = relations(marketingCategories, ({ many }) => ({
  products: many(marketingProducts),
}));

export const marketingProductsRelations = relations(marketingProducts, ({ one }) => ({
  category: one(marketingCategories, {
    fields: [marketingProducts.categoryId],
    references: [marketingCategories.id],
  }),
}));

// ---------------------------------------------------------------------------
// Terms & Conditions (v0.2 — streetmove-sync-port)
// ---------------------------------------------------------------------------

export const termsVersions = pgTable("terms_versions", {
  id: uuid("id").primaryKey().defaultRandom(),
  versionNumber: integer("version_number").notNull().unique(),
  title: varchar("title", { length: 255 }).notNull(),
  content: text("content").notNull(),
  summary: text("summary"),
  isCurrent: integer("is_current").notNull().default(0),
  isBlocking: integer("is_blocking").notNull().default(1),
  publishedAt: timestamp("published_at"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const userTermsAcceptance = pgTable("user_terms_acceptance", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  termsVersionId: uuid("terms_version_id").notNull().references(() => termsVersions.id, { onDelete: "cascade" }),
  acceptedAt: timestamp("accepted_at").notNull().defaultNow(),
  ipAddress: varchar("ip_address", { length: 45 }),
  userAgent: text("user_agent"),
}, (t) => [
  uniqueIndex("idx_user_terms_unique").on(t.userId, t.termsVersionId),
]);

export const termsVersionsRelations = relations(termsVersions, ({ one, many }) => ({
  creator: one(users, {
    fields: [termsVersions.createdBy],
    references: [users.id],
  }),
  acceptances: many(userTermsAcceptance),
}));

export const userTermsAcceptanceRelations = relations(userTermsAcceptance, ({ one }) => ({
  user: one(users, {
    fields: [userTermsAcceptance.userId],
    references: [users.id],
  }),
  termsVersion: one(termsVersions, {
    fields: [userTermsAcceptance.termsVersionId],
    references: [termsVersions.id],
  }),
}));

export type TermsVersion = typeof termsVersions.$inferSelect;
export type NewTermsVersion = typeof termsVersions.$inferInsert;
export type UserTermsAcceptance = typeof userTermsAcceptance.$inferSelect;
export type NewUserTermsAcceptance = typeof userTermsAcceptance.$inferInsert;

// ---------------------------------------------------------------------------
// Push Notifications + Notification Inbox (v0.3 — push-notifications)
// ---------------------------------------------------------------------------

export const notificationTypeEnum = pgEnum('notification_type_enum', [
  'info', 'success', 'warning', 'error', 'action',
]);

export const notificationPriorityEnum = pgEnum('notification_priority_enum', [
  'P1', 'P2', 'P3',
]);

export const notificationCategoryEnum = pgEnum('notification_category_enum', [
  'system', 'account', 'billing', 'marketing', 'social', 'custom',
]);

export const pushSubscriptionStatusEnum = pgEnum('push_subscription_status', [
  'active', 'revoked', 'expired',
]);

export const notificationChannelEnum = pgEnum('notification_channel', [
  'inbox', 'push',
]);

export type NotificationType = (typeof notificationTypeEnum.enumValues)[number];
export type NotificationPriority = (typeof notificationPriorityEnum.enumValues)[number];
export type NotificationCategory = (typeof notificationCategoryEnum.enumValues)[number];
export type PushSubscriptionStatus = (typeof pushSubscriptionStatusEnum.enumValues)[number];
export type NotificationChannel = (typeof notificationChannelEnum.enumValues)[number];

// Inbox de notificaciones (inbox-first: toda notificación se persiste aquí;
// push es canal de delivery adicional, no la fuente).
export const notifications = pgTable("notifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: notificationTypeEnum("type").notNull(),
  priority: notificationPriorityEnum("priority").notNull().default('P2'),
  title: varchar("title", { length: 255 }).notNull(),
  body: text("body"),
  ctaUrl: varchar("cta_url", { length: 500 }),
  ctaLabel: varchar("cta_label", { length: 50 }),
  read: integer("read").notNull().default(0),
  groupId: uuid("group_id"),
  category: notificationCategoryEnum("category").notNull().default('system'),
  deletedAt: timestamp("deleted_at"),
  metadata: json("metadata"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  index("notifications_user_deleted_idx").on(table.userId, table.deletedAt),
  index("notifications_category_idx").on(table.category),
]);

// Subscripciones push (Web Push / VAPID). UNIQUE (userId, endpoint) evita
// duplicados por dispositivo; status controla revoke/expired.
export const pushSubscriptions = pgTable("push_subscriptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  deviceType: varchar("device_type", { length: 20 }).notNull().default('desktop'),
  browser: varchar("browser", { length: 50 }),
  os: varchar("os", { length: 50 }),
  status: pushSubscriptionStatusEnum("status").notNull().default('active'),
  lastActiveAt: timestamp("last_active_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  uniqueIndex("push_subscriptions_user_endpoint_idx").on(table.userId, table.endpoint),
  index("push_subscriptions_user_status_idx").on(table.userId, table.status),
  index("push_subscriptions_status_idx").on(table.status),
  index("push_subscriptions_endpoint_idx").on(table.endpoint),
]);

// CTR analytics de clicks en notificaciones push.
export const pushClickEvents = pgTable("push_click_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  endpoint: text("endpoint").notNull(),
  url: varchar("url", { length: 500 }),
  eventType: varchar("event_type", { length: 50 }),
  clickedAt: timestamp("clicked_at").notNull().defaultNow(),
}, (table) => [
  index("push_click_events_user_clicked_idx").on(table.userId, table.clickedAt),
]);

// Preferencias por canal/categoría. UNIQUE (userId, channel, category):
// desactivar push mantiene inbox.
export const notificationPreferences = pgTable("notification_preferences", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  channel: notificationChannelEnum("channel").notNull(),
  category: notificationCategoryEnum("category").notNull(),
  enabled: boolean("enabled").notNull().default(true),
}, (table) => [
  uniqueIndex("notification_preferences_user_channel_category_idx").on(table.userId, table.channel, table.category),
]);

export const notificationsRelations = relations(notifications, ({ one }) => ({
  user: one(users, {
    fields: [notifications.userId],
    references: [users.id],
  }),
}));

export const pushSubscriptionsRelations = relations(pushSubscriptions, ({ one }) => ({
  user: one(users, {
    fields: [pushSubscriptions.userId],
    references: [users.id],
  }),
}));

export const pushClickEventsRelations = relations(pushClickEvents, ({ one }) => ({
  user: one(users, {
    fields: [pushClickEvents.userId],
    references: [users.id],
  }),
}));

export const notificationPreferencesRelations = relations(notificationPreferences, ({ one }) => ({
  user: one(users, {
    fields: [notificationPreferences.userId],
    references: [users.id],
  }),
}));

export type Notification = typeof notifications.$inferSelect;
export type NewNotification = typeof notifications.$inferInsert;
export type PushSubscription = typeof pushSubscriptions.$inferSelect;
export type NewPushSubscription = typeof pushSubscriptions.$inferInsert;
export type PushClickEvent = typeof pushClickEvents.$inferSelect;
export type NewPushClickEvent = typeof pushClickEvents.$inferInsert;
export type NotificationPreference = typeof notificationPreferences.$inferSelect;
export type NewNotificationPreference = typeof notificationPreferences.$inferInsert;

// ---------------------------------------------------------------------------
// Media Library (v0.2 — media-library): metadatos de archivos en Vercel Blob
// ---------------------------------------------------------------------------

// uploadedBy con onDelete set null: el usuario puede borrarse sin borrar el
// archivo (y prepara FKs futuras Fase D: photoFileId/logoFileId pattern).
export const uploadedFiles = pgTable("uploaded_files", {
  id: uuid("id").primaryKey().defaultRandom(),
  filename: varchar("filename", { length: 255 }).notNull(),        // pathname blob (legible)
  originalName: varchar("original_name", { length: 255 }).notNull(), // nombre crudo del cliente
  mimeType: varchar("mime_type", { length: 100 }).notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  storagePath: varchar("storage_path", { length: 500 }),           // blob.pathname
  blobUrl: varchar("blob_url", { length: 500 }),                   // blob.url (único por random-suffix)
  uploadedBy: uuid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  // Fase Q (media-forense): 5 columnas escalares — sin jsonb porque el dedup
  // necesita índice único sobre el hash (convención baches).
  sha256: varchar("sha256", { length: 64 }),                      // hex crudo; NULL = fila pre-existente/sin hash
  exifLat: doublePrecision("exif_lat"),                           // advisory, nunca bloquea el upload
  exifLng: doublePrecision("exif_lng"),
  exifTakenAt: timestamp("exif_taken_at"),                        // DateTimeOriginal → UTC (exifr)
  provenance: varchar("provenance", { length: 20 })
    .notNull()
    .default("UNVERIFIED"),                                       // SUSPICIOUS|OLD_PHOTO|TRUSTED|UNVERIFIED
}, (table) => [
  index("uploaded_files_uploaded_by_idx").on(table.uploadedBy),
  index("uploaded_files_created_at_idx").on(table.createdAt),      // orden del listado
  // Índice parcial único: filas viejas (NULL) no rompen el índice;
  // dos INSERT simultáneos idénticos → el segundo lanza 23505.
  uniqueIndex("uploaded_files_sha256_unique")
    .on(table.sha256)
    .where(sql`${table.sha256} is not null`),
]);

export type UploadedFile = typeof uploadedFiles.$inferSelect;
export type NewUploadedFile = typeof uploadedFiles.$inferInsert;

// ---------------------------------------------------------------------------
// Contactos (v0.2 — contactos-persistidos): bandeja admin de mensajes
// ---------------------------------------------------------------------------

// Sin FK a users (visitantes anónimos); sin ip/userAgent (queda en audit_logs del CREATE).
export const contactStatusEnum = pgEnum('contact_status', ['new', 'contacted', 'closed']);
export type ContactStatus = (typeof contactStatusEnum.enumValues)[number];

export const contactMessages = pgTable("contact_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 200 }).notNull(),
  email: varchar("email", { length: 255 }).notNull(),
  message: text("message").notNull(),
  status: contactStatusEnum("status").notNull().default('new'),
  notes: text("notes"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  index("contact_messages_status_created_idx").on(table.status, table.createdAt), // bandeja filtrable + orden recientes
]);

export type ContactMessage = typeof contactMessages.$inferSelect;
export type NewContactMessage = typeof contactMessages.$inferInsert;

// ---------------------------------------------------------------------------
// Galerías de fotos (v0.2 — galleries-cms)
// ---------------------------------------------------------------------------

export const galleries = pgTable("galleries", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: varchar("key", { length: 100 }).notNull().unique(),
  name: varchar("name", { length: 200 }).notNull(),
  description: text("description"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const galleryImages = pgTable("gallery_images", {
  id: uuid("id").primaryKey().defaultRandom(),
  galleryId: uuid("gallery_id").notNull().references(() => galleries.id, { onDelete: "cascade" }),
  url: varchar("url", { length: 500 }).notNull(),
  alt: varchar("alt", { length: 300 }).notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  uniqueIndex("gallery_images_gallery_url_idx").on(table.galleryId, table.url),
  index("gallery_images_gallery_sort_idx").on(table.galleryId, table.sortOrder),
]);

export const galleriesRelations = relations(galleries, ({ many }) => ({
  images: many(galleryImages),
}));

export const galleryImagesRelations = relations(galleryImages, ({ one }) => ({
  gallery: one(galleries, { fields: [galleryImages.galleryId], references: [galleries.id] }),
}));

export type Gallery = typeof galleries.$inferSelect;
export type NewGallery = typeof galleries.$inferInsert;
export type GalleryImage = typeof galleryImages.$inferSelect;
export type NewGalleryImage = typeof galleryImages.$inferInsert;

// ---------------------------------------------------------------------------
// Traducciones de contenido (v0.2 — i18n público es+en, change 2026-10-31-i18n)
// ---------------------------------------------------------------------------

/**
 * Traducciones de contenido por campo (i18n público es+en, technical-design §5).
 * Tabla genérica/polimórfica: SIN FK a las tablas destino (entity_id es text
 * porque puede ser uuid O marketing_settings.key) y sin relations. `es` es la
 * fuente de verdad y NUNCA se escribe aquí (TARGET_LOCALES = ['en']).
 * Colocada al EOF para preservar las anclas del drift guard blueprint (§11 R3).
 */
export const contentTranslations = pgTable("content_translations", {
  id: uuid("id").primaryKey().defaultRandom(),
  entityType: text("entity_type").notNull(),   // registry Zod: page|section|post|product|category|settings
  entityId: text("entity_id").notNull(),       // uuid de la entidad O marketing_settings.key (varchar) → text, no uuid
  field: text("field").notNull(),              // ruta dot desde la raíz: 'title', 'config.hero.title', 'navLinks.0.label', '$'
  locale: text("locale").notNull(),            // solo 'en' escrito (Zod); text preparado pt-BR (sin ALTER TYPE)
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  uniqueIndex("content_translations_unique_idx").on(table.entityType, table.entityId, table.field, table.locale),
  index("content_translations_entity_idx").on(table.entityType, table.entityId, table.locale),
]);

export type ContentTranslation = typeof contentTranslations.$inferSelect;
export type NewContentTranslation = typeof contentTranslations.$inferInsert;

// ---------------------------------------------------------------------------
// Multi-tenancy (v0.2 — Fase P, change 2026-11-01-multitenancy)
// ---------------------------------------------------------------------------

// Registro de tenants (spec §4.1): slug único sanitizado (^[a-z0-9_]{2,100}$,
// validado en resolveTenantSlug/withTenant), SIN region/boundaries/user_tenants (D1).
export const tenants = pgTable("tenants", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: varchar("slug", { length: 100 }).notNull().unique(),
  name: varchar("name", { length: 255 }),
  status: varchar("status", { length: 20 }).notNull().default("ACTIVE"),
  settings: jsonb("settings").notNull().default({}),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type Tenant = typeof tenants.$inferSelect;
export type NewTenant = typeof tenants.$inferInsert;

// ---------------------------------------------------------------------------
// Fase R — Módulo rúbricas / evaluaciones (2026-11-02-rubricas-pdf)
// ---------------------------------------------------------------------------

// Nombres genéricos ya usados en origen (D1). Renombres: studentId→subjectId,
// teacherId→evaluatorId. Sin category/scope/academyId/courseId/deletedAt/readAt.
// ND-5: 2 enums (no 3) — los niveles son filas, no enum. pgEnum al FINAL del
// archivo para que db:generate emita solo ALTER TYPE ... ADD VALUE.

export const rubricStatusEnum = pgEnum('rubric_status', ['draft', 'active', 'archived']);
export const evaluationStatusEnum = pgEnum('evaluation_status', ['draft', 'published']);

export type RubricStatus = (typeof rubricStatusEnum.enumValues)[number];
export type EvaluationStatus = (typeof evaluationStatusEnum.enumValues)[number];

// Rúbrica: ownerId = creador (auditoría). Archivar = soft (status), NUNCA
// hard delete: las evaluaciones la referencian (D6).
export const rubrics = pgTable("rubrics", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: uuid("owner_id").notNull().references(() => users.id, { onDelete: "no action" }),
  title: varchar("title", { length: 200 }).notNull(),
  status: rubricStatusEnum("status").notNull().default('draft'),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  index("rubrics_owner_idx").on(table.ownerId),
  index("rubrics_status_idx").on(table.status),
]);

// Niveles fijos 4 creados en la tx de creación: Excelente 4 / Bueno 3 /
// Aceptable 2 / En desarrollo 1 (escala fija, sin enum).
export const rubricLevels = pgTable("rubric_levels", {
  id: uuid("id").primaryKey().defaultRandom(),
  rubricId: uuid("rubric_id").notNull().references(() => rubrics.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 100 }).notNull(),
  score: integer("score").notNull(),
  sortOrder: integer("sort_order").notNull(),
}, (table) => [index("rubric_levels_rubric_idx").on(table.rubricId)]);

export const rubricCriteria = pgTable("rubric_criteria", {
  id: uuid("id").primaryKey().defaultRandom(),
  rubricId: uuid("rubric_id").notNull().references(() => rubrics.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 200 }).notNull(),
  sortOrder: integer("sort_order").notNull(),
}, (table) => [index("rubric_criteria_rubric_idx").on(table.rubricId)]);

// Descriptor por (criterio, nivel): UNIQUE evita duplicados en la matriz.
export const rubricDescriptors = pgTable("rubric_descriptors", {
  id: uuid("id").primaryKey().defaultRandom(),
  criteriaId: uuid("criteria_id").notNull().references(() => rubricCriteria.id, { onDelete: "cascade" }),
  levelId: uuid("level_id").notNull().references(() => rubricLevels.id, { onDelete: "cascade" }),
  text: text("text").notNull(),
}, (table) => [
  uniqueIndex("rubric_descriptors_criteria_level_idx").on(table.criteriaId, table.levelId),
]);

// Evaluación versionada: version SOLO en publicadas (NULL = draft, D6).
// totalScore/maxScore denormalizados → historial estable ante ediciones.
export const evaluations = pgTable("evaluations", {
  id: uuid("id").primaryKey().defaultRandom(),
  subjectId: uuid("subject_id").notNull().references(() => users.id, { onDelete: "no action" }),
  evaluatorId: uuid("evaluator_id").notNull().references(() => users.id, { onDelete: "no action" }),
  rubricId: uuid("rubric_id").notNull().references(() => rubrics.id, { onDelete: "no action" }),
  status: evaluationStatusEnum("status").notNull().default('draft'),
  version: integer("version"),                       // NULL en draft
  totalScore: integer("total_score"),
  maxScore: integer("max_score"),
  globalComment: text("global_comment"),
  publishedAt: timestamp("published_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  index("evaluations_subject_idx").on(table.subjectId),
  index("evaluations_evaluator_idx").on(table.evaluatorId),
  index("evaluations_rubric_idx").on(table.rubricId),
  index("evaluations_subject_rubric_status_idx").on(table.subjectId, table.rubricId, table.status),
  // Anti-carrera del versionado (mejora sobre el origen): dos publishes
  // concurrentes con el mismo MAX(version) → 23505 → 409 VERSION_CONFLICT.
  uniqueIndex("evaluations_subject_rubric_version_idx")
    .on(table.subjectId, table.rubricId, table.version)
    .where(sql`${table.status} = 'published'`),
]);

// Scores por criterio. FKs SIN cascade a criteria/levels: historial protegido
// (y motivo del 409 RUBRIC_LOCKED de ND-4).
export const evaluationScores = pgTable("evaluation_scores", {
  id: uuid("id").primaryKey().defaultRandom(),
  evaluationId: uuid("evaluation_id").notNull().references(() => evaluations.id, { onDelete: "cascade" }),
  criteriaId: uuid("criteria_id").notNull().references(() => rubricCriteria.id, { onDelete: "no action" }),
  levelId: uuid("level_id").notNull().references(() => rubricLevels.id, { onDelete: "no action" }),
  score: integer("score").notNull(),
  comment: text("comment"),
}, (table) => [
  uniqueIndex("evaluation_scores_evaluation_criteria_idx").on(table.evaluationId, table.criteriaId),
]);

// Relations (patrón galleries): las queries usan joins explícitos, pero el
// set relacional mantiene coherente el `with:` de db.query.
export const rubricsRelations = relations(rubrics, ({ many }) => ({
  levels: many(rubricLevels),
  criteria: many(rubricCriteria),
}));

export const rubricLevelsRelations = relations(rubricLevels, ({ one }) => ({
  rubric: one(rubrics, { fields: [rubricLevels.rubricId], references: [rubrics.id] }),
}));

export const rubricCriteriaRelations = relations(rubricCriteria, ({ one, many }) => ({
  rubric: one(rubrics, { fields: [rubricCriteria.rubricId], references: [rubrics.id] }),
  descriptors: many(rubricDescriptors),
}));

export const rubricDescriptorsRelations = relations(rubricDescriptors, ({ one }) => ({
  criteria: one(rubricCriteria, { fields: [rubricDescriptors.criteriaId], references: [rubricCriteria.id] }),
  level: one(rubricLevels, { fields: [rubricDescriptors.levelId], references: [rubricLevels.id] }),
}));

export const evaluationsRelations = relations(evaluations, ({ one, many }) => ({
  subject: one(users, { fields: [evaluations.subjectId], references: [users.id] }),
  evaluator: one(users, { fields: [evaluations.evaluatorId], references: [users.id] }),
  rubric: one(rubrics, { fields: [evaluations.rubricId], references: [rubrics.id] }),
  scores: many(evaluationScores),
}));

export const evaluationScoresRelations = relations(evaluationScores, ({ one }) => ({
  evaluation: one(evaluations, { fields: [evaluationScores.evaluationId], references: [evaluations.id] }),
  criteria: one(rubricCriteria, { fields: [evaluationScores.criteriaId], references: [rubricCriteria.id] }),
  level: one(rubricLevels, { fields: [evaluationScores.levelId], references: [rubricLevels.id] }),
}));

// Types inferidos (patrón del archivo).
export type Rubric = typeof rubrics.$inferSelect;
export type NewRubric = typeof rubrics.$inferInsert;
export type RubricLevel = typeof rubricLevels.$inferSelect;
export type NewRubricLevel = typeof rubricLevels.$inferInsert;
export type RubricCriteria = typeof rubricCriteria.$inferSelect;
export type NewRubricCriteria = typeof rubricCriteria.$inferInsert;
export type RubricDescriptor = typeof rubricDescriptors.$inferSelect;
export type NewRubricDescriptor = typeof rubricDescriptors.$inferInsert;
export type Evaluation = typeof evaluations.$inferSelect;
export type NewEvaluation = typeof evaluations.$inferInsert;
export type EvaluationScore = typeof evaluationScores.$inferSelect;
export type NewEvaluationScore = typeof evaluationScores.$inferInsert;
