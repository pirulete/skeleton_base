import { validateAdmin } from "@/lib/auth/admin-guard";
import { listContactMessages } from "@/lib/db/queries/contacts";
import { ContactsTable } from "@/components/admin/contacts/contacts-table";
import type { ContactMessage } from "@/lib/db/schema";

/**
 * /admin/contacts — bandeja de contactos (capability `contacts.view`).
 * Server component: guard + fetch inicial con SQL real; la tabla es client.
 * Degradado (O4): si la tabla `contact_messages` no existe (migración 0006
 * sin apply) la página NO 500 → banner "Migración pendiente" + tabla oculta.
 */
export default async function AdminContactsPage() {
  await validateAdmin("contacts.view");

  let dbReady = true;
  let initial: { contacts: ContactMessage[]; total: number } = { contacts: [], total: 0 };
  try {
    initial = await listContactMessages({ limit: 50, offset: 0 });
  } catch (error) {
    dbReady = false;
    console.error("[admin/contacts] DB no disponible:", error);
  }

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 md:px-6">
      <div>
        <h1 className="text-2xl font-bold">Contacts</h1>
        <p className="text-sm text-muted-foreground">
          Mensajes del formulario público del sitio (triage: nuevo, contactado, cerrado)
        </p>
      </div>

      {!dbReady && (
        <div
          role="status"
          className="rounded-md bg-muted px-4 py-3 text-sm text-muted-foreground"
        >
          Migración pendiente — ejecutar pnpm run db:migrate (tabla contact_messages ausente).
        </div>
      )}

      <ContactsTable
        initialContacts={initial.contacts}
        initialTotal={initial.total}
        dbReady={dbReady}
      />
    </div>
  );
}
