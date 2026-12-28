/**
 * Taxonomía de categorías del visor de auditoría (Fase 4 — backport del
 * filtro `category` de StreetMove, adaptado a los action types del skeleton).
 *
 * Por qué existe: `audit_logs` mezcla 31 action types + los genéricos
 * (CREATE/UPDATE/DELETE que comparten action_type entre entidades). El
 * filtro por `action` solo no agrupa; la categoría OR de acciones
 * específicas con la rama genérica por `entity_name` sí.
 *
 * Puro (sin imports de DB): lo consumen el query builder y el schema Zod.
 * La lista `actions`/`entities` es declarativa — un action type nuevo en
 * `lib/audit/` solo necesita agregarse acá para ser filtrable.
 */

/** Genéricos: mismo action_type para muchas entidades → se filtran por entity_name. */
export const GENERIC_ACTIONS = ["CREATE", "UPDATE", "DELETE"] as const;

export type AuditCategoryId =
  | "auth"
  | "security"
  | "users"
  | "content"
  | "notifications"
  | "terms"
  | "other";

export type AuditCategoryDef = {
  /** Label legible para los chips del filtro. */
  label: string;
  /** Action types específicos de la categoría. */
  actions: string[];
  /** Entidades que entran vía los genéricos CREATE/UPDATE/DELETE. */
  entities: string[];
};

export const AUDIT_CATEGORIES: Record<AuditCategoryId, AuditCategoryDef> = {
  auth: {
    label: "Autenticación",
    actions: [
      "LOGIN",
      "LOGOUT",
      "SESSION_CREATE",
      "SESSION_DELETE",
      "CHANGE_PASSWORD",
      "RESET_PASSWORD",
      "VERIFY_EMAIL",
      "TERMS_ACCEPTED",
    ],
    entities: [],
  },
  security: {
    label: "Seguridad",
    actions: [
      "SECURITY_EVENT",
      "STEP_UP_VERIFIED",
      "SESSIONS_REVOKED",
      "SESSION_CONFIG_UPDATED",
    ],
    entities: [],
  },
  users: {
    label: "Usuarios",
    actions: ["AVATAR_UPLOADED", "AVATAR_DELETED"],
    entities: ["user"],
  },
  content: {
    label: "Contenido",
    actions: [
      "RUBRIC_CREATED",
      "RUBRIC_UPDATED",
      "RUBRIC_ARCHIVED",
      "EVALUATION_CREATED",
      "EVALUATION_UPDATED",
      "EVALUATION_PUBLISHED",
    ],
    entities: [
      "marketing_page",
      "marketing_section",
      "marketing_post",
      "marketing_product",
      "marketing_category",
      "marketing_settings",
      "contact_message",
      "gallery",
      "gallery_image",
      "uploaded_file",
    ],
  },
  notifications: {
    label: "Notificaciones",
    actions: [
      "PUSH_SUBSCRIPTION_CREATED",
      "PUSH_SUBSCRIPTION_REVOKED",
      "PUSH_DIRECT_SENT",
      "PUSH_BROADCAST_SENT",
      "NOTIFICATION_HIDDEN",
      "NOTIFICATION_DELETED",
      "BROADCAST_DELETED",
    ],
    entities: ["notification", "push_subscriptions", "broadcasts"],
  },
  terms: {
    label: "Términos",
    actions: ["TERMS_VERSION_PUBLISHED"],
    entities: ["terms_version", "user_terms_acceptance"],
  },
  // `other` = negación de todas las anteriores (nada se pierde: un evento que
  // no matchea ninguna categoría cae aquí, incl. action types futuros aún no
  // categorizados).
  other: {
    label: "Otros",
    actions: [],
    entities: [],
  },
};

/** Ids válidos (orden estable para los chips del filtro). */
export const AUDIT_CATEGORY_IDS = [
  "auth",
  "security",
  "users",
  "content",
  "notifications",
  "terms",
  "other",
] as const;

/**
 * Set de la categoría (copias defensivas: el caller nunca muta el registro).
 * `other` → sets vacíos (se resuelve como negación en el query builder).
 */
export function getCategorySet(category: AuditCategoryId): {
  actions: string[];
  entities: string[];
} {
  const def = AUDIT_CATEGORIES[category];
  return { actions: [...def.actions], entities: [...def.entities] };
}

/** ¿Es un action type genérico (CREATE/UPDATE/DELETE)? */
export function isGenericAction(action: string): boolean {
  return (GENERIC_ACTIONS as readonly string[]).includes(action);
}

/**
 * Unión de TODAS las categorías (para la negación de `other`).
 * Se excluye `other` (sus sets están vacíos por diseño).
 */
export function getAllCategoryConditions(): { actions: string[]; entities: string[] } {
  const actions = new Set<string>();
  const entities = new Set<string>();
  for (const id of AUDIT_CATEGORY_IDS) {
    if (id === "other") continue;
    const set = getCategorySet(id);
    set.actions.forEach((a) => actions.add(a));
    set.entities.forEach((e) => entities.add(e));
  }
  return { actions: [...actions], entities: [...entities] };
}
