/**
 * Máscara de PII — Ley 21.719 (Fase 4, port desde agent-platform).
 *
 * Puro: sin IO, sin dependencias. Detecta y enmascara datos personales en
 * TEXTOS LIBRES (mensajes de error, logs, reportes) antes de que salgan del
 * proceso. Los reemplazos son identificables (`[EMAIL_PROTEGIDO]`) para que
 * un humano siga entiendo el evento sin ver el dato.
 *
 * Dónde se aplica hoy: el log central de errores de `lib/api-handler.ts`
 * (los mensajes de error/stack con frecuencia embeben emails, RUT o montos
 * de tarjeta).
 *
 * Dónde NO se aplica (decisión documentada): `audit_logs` — el actor/target
 * email es negocio (el visor lo muestra y la auditoría perdería utilidad);
 * ahí la protección es el guard `audit.view` (solo SUPER_ADMIN), no el
 * enmascaramiento.
 */

/** Patrón de PII: regex GLOBAL (se reutiliza con `lastIndex` reseteado). */
export interface PIIPattern {
  name: string;
  regex: RegExp;
  mask: string;
  description: string;
}

/** Patrones genéricos + chilenos (los genéricos primero: email/rut no se solapan). */
export const PII_PATTERNS: PIIPattern[] = [
  {
    name: "EMAIL",
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    mask: "[EMAIL_PROTEGIDO]",
    description: "Correo electrónico",
  },
  {
    name: "RUT",
    regex: /\b\d{1,2}\.?\d{3}\.?\d{3}-[0-9kK]\b/g,
    mask: "[RUT_PROTEGIDO]",
    description: "RUT chileno (12.345.678-K)",
  },
  {
    name: "CARD",
    // Sin anidamiento de cuantificadores (anti ReDoS / security lint):
    // variantes explícitas 16/15 dígitos + agrupado "4111 1111 1111 1111".
    regex: /\b(?:4\d{15}|5[1-5]\d{14}|3[47]\d{13})\b|\b\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}\b/g,
    mask: "[TARJETA_PROTEGIDA]",
    description: "Número de tarjeta (Visa/Mastercard/Amex, con o sin separadores)",
  },
  {
    name: "ACCOUNT_NUMBER",
    regex: /\b(?:cuenta|cta|cuenta\s+n[uú]mero)\s*[:#]?\s*\d{6,12}\b/gi,
    mask: "[CUENTA_PROTEGIDA]",
    description: "Número de cuenta bancaria",
  },
  {
    // PHONE va DESPUÉS de ACCOUNT: "cuenta: 12345678901" contiene 8 dígitos
    // seguidos que el patrón de teléfono matchearía primero (orden = primer
    // patrón gana; el de cuenta es más específico por la etiqueta).
    name: "PHONE_CL",
    // Dos ramas lineales (sin cuantificadores anidados): con prefijo +56 y
    // el formato móvil local 9 XXXX XXXX.
    regex: /\+?56\s9\s?\d{4}[\s-]?\d{4}\b|\b9[\s-]?\d{4}[\s-]?\d{4}\b/g,
    mask: "[TELEFONO_PROTEGIDO]",
    description: "Teléfono chileno (+56 9 1234 5678)",
  },
];

export type PIIMask = {
  type: string;
  masked: string;
};

export type PIIFilterResult = {
  filteredText: string;
  /** Tipos detectados (sin el dato original: el resultado NO lo expone). */
  masksFound: PIIMask[];
  hasPII: boolean;
};

/**
 * Enmascara PII en un string. Nunca devuelve el dato original en el
 * resultado (solo el tipo detectado + el texto ya filtrado).
 *
 * Nota: el orden importa — CARD va antes que PHONE porque un número largo
 * con espacios matchea ambos; el primer patrón gana.
 */
export function filterPII(text: string): PIIFilterResult {
  let filteredText = text;
  const masksFound: PIIMask[] = [];

  for (const pattern of PII_PATTERNS) {
    // `g` comparte lastIndex entre llamadas → se resetea explícitamente.
    pattern.regex.lastIndex = 0;
    if (!pattern.regex.test(filteredText)) continue;
    pattern.regex.lastIndex = 0;
    const matches = filteredText.match(pattern.regex);
    if (!matches) continue;
    for (const match of matches) {
      if (!masksFound.some((m) => m.type === pattern.name)) {
        masksFound.push({ type: pattern.name, masked: pattern.mask });
      }
      filteredText = filteredText.split(match).join(pattern.mask);
    }
  }

  return { filteredText, masksFound, hasPII: masksFound.length > 0 };
}

/**
 * Enmascara recursivamente strings dentro de estructuras (objects/arrays).
 * Útil para mensajes de error con `extra`, metadatos serializados, etc.
 * Preserva la forma del input (mismas keys, mismos tipos de hoja no-string).
 */
export function maskPiiDeep<T>(value: T): T {
  if (typeof value === "string") return filterPII(value).filteredText as unknown as T;
  if (Array.isArray(value)) return value.map((v) => maskPiiDeep(v)) as unknown as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      out[key] = maskPiiDeep(v);
    }
    return out as unknown as T;
  }
  return value;
}

/**
 * Texto seguro para logs: aplica `filterPII` solo si hay algo que filtrar
 * (coste cero para el 99% de mensajes sin PII).
 */
export function safeLogText(text: string): string {
  const result = filterPII(text);
  return result.hasPII ? result.filteredText : text;
}
