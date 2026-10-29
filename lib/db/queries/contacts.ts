import { db } from "@/lib/db";
import { desc, eq, sql } from "drizzle-orm";
import { contactMessages } from "@/lib/db/schema";
import type { ContactMessage, ContactStatus } from "@/lib/db/schema";

export type { ContactMessage, ContactStatus };

/** Inserta un contacto público con status por defecto 'new'. */
export async function createContactMessage(data: {
  name: string;
  email: string;
  message: string;
}): Promise<ContactMessage> {
  const [row] = await db
    .insert(contactMessages)
    .values(data)
    .returning();
  return row;
}

/** Lista paginada de contactos (bandeja admin), con filtro opcional por status. */
export async function listContactMessages(
  opts: { status?: ContactStatus; limit?: number; offset?: number } = {}
): Promise<{ contacts: ContactMessage[]; total: number }> {
  const limit = Math.min(100, Math.max(1, opts.limit ?? 50));
  const offset = Math.max(0, opts.offset ?? 0);
  const where = opts.status ? eq(contactMessages.status, opts.status) : undefined;

  const contacts = await db.query.contactMessages.findMany({
    where,
    orderBy: [desc(contactMessages.createdAt)],
    limit,
    offset,
  });

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(contactMessages)
    .where(where);

  return { contacts, total: count };
}

export async function getContactMessageById(
  id: string
): Promise<ContactMessage | undefined> {
  return db.query.contactMessages.findFirst({
    where: eq(contactMessages.id, id),
  });
}

/** Triage parcial: Drizzle ignora campos `undefined` (patch), siempre renueva updatedAt. */
export async function updateContactTriage(
  id: string,
  data: { status?: ContactStatus; notes?: string | null }
): Promise<ContactMessage | undefined> {
  const [row] = await db
    .update(contactMessages)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(contactMessages.id, id))
    .returning();
  return row;
}
