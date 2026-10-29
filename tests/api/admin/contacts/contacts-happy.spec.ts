/**
 * Happy-path de Contactos (SQL real contra NeonDB).
 * Cubre: POST público → fila en contact_messages → GET admin la lista →
 * PATCH triage cambia status → audit_logs registra UPDATE con actor →
 * 400 body vacío → 404 id inexistente.
 * Skips ambientales documentados (convención Fase C / O1 del design-review):
 *  - sin DATABASE_URL → todo el archivo (SQL real);
 *  - servidor no disponible en BASE_URL;
 *  - migración 0006 sin apply (tabla contact_messages ausente en information_schema).
 * @group api
 */
import { test, expect } from "@playwright/test";
import {
  BASE_URL,
  contactTableReady,
  createAdminContext,
  createUser,
  deleteUserByEmail,
  getPool,
  serverUp,
} from "../marketing/helpers";

const ADMIN_EMAIL = `admin-contacts-${Date.now()}@test.local`;
const ADMIN_PASSWORD = "TestPass123!";
const CONTACT_EMAIL = `contact-happy-${Date.now()}@test.local`;

const HAS_DB = Boolean(process.env.DATABASE_URL);

test.describe("Admin contacts — happy-path", () => {
  if (!HAS_DB) {
    test.skip("Requiere DATABASE_URL (SQL real contra NeonDB)", () => {});
    return;
  }

  let tableReady = false;
  let ctx: Awaited<ReturnType<typeof createAdminContext>> | null = null;
  let adminId = "";

  test.beforeAll(async () => {
    // Verificación de columna post-migración (regla AGENTS.md): el migrador
    // puede reportar éxito sin ejecutar el SQL → skip explícito si falta.
    tableReady = await contactTableReady();
    if (!tableReady) return;

    await createUser({ role: "ADMIN", email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    ctx = await createAdminContext(ADMIN_EMAIL, ADMIN_PASSWORD);
    const { rows: userRows } = await getPool().query(`SELECT id FROM users WHERE email = $1`, [
      ADMIN_EMAIL,
    ]);
    adminId = userRows[0]?.id ?? "";
  });

  test.afterAll(async () => {
    await ctx?.dispose();
    if (tableReady) {
      const pool = getPool();
      await pool.query(`DELETE FROM contact_messages WHERE email LIKE $1`, [`%@test.local`]);
    }
    if (HAS_DB) await deleteUserByEmail(ADMIN_EMAIL).catch(() => undefined);
  });

  test("GET admin 200 {contacts,total} + query inválida 400", async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0006 sin apply (tabla contact_messages ausente) — ejecutar pnpm run db:migrate");

    const res = await ctx!.get("/api/admin/contacts?limit=1&offset=0");
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.contacts)).toBe(true);
    expect(body.contacts.length).toBeLessThanOrEqual(1);
    expect(typeof body.total).toBe("number");

    // Filtro status válido → 200; query inválida → 400 Zod
    const filtered = await ctx!.get("/api/admin/contacts?status=new");
    expect(filtered.status()).toBe(200);

    const bad = await ctx!.get("/api/admin/contacts?limit=999");
    expect(bad.status()).toBe(400);
  });

  test("POST público → fila SQL real → GET → PATCH → audit → 400 → 404", async ({ request }) => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
    test.skip(!tableReady, "Migración 0006 sin apply (tabla contact_messages ausente) — ejecutar pnpm run db:migrate");

    // 1) POST público (contexto anónimo) — retrocompat {ok:true} 200
    const payload = {
      name: "Contacto Happy",
      email: CONTACT_EMAIL,
      message: "Mensaje de prueba del happy-path de contactos.",
    };
    const post = await request.post(`${BASE_URL}/api/public/contact`, { data: payload });
    expect(post.status()).toBe(200);
    expect(await post.json()).toEqual({ ok: true });

    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT id, status, email FROM contact_messages WHERE email = $1 ORDER BY created_at DESC`,
      [CONTACT_EMAIL]
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("new");
    const contactId = rows[0].id as string;

    // 2) GET admin lista el contacto recién creado
    const list = await ctx!.get(`/api/admin/contacts?status=new`);
    expect(list.status()).toBe(200);
    const listed = await list.json();
    expect(
      listed.contacts.some((c: { id: string }) => c.id === contactId)
    ).toBe(true);
    expect(typeof listed.total).toBe("number");

    // 3) PATCH triage → 200 + fila actualizada en DB
    const patch = await ctx!.patch(`/api/admin/contacts/${contactId}`, {
      data: { status: "contacted", notes: "triage del happy-path" },
    });
    expect(patch.status()).toBe(200);
    const { contact } = await patch.json();
    expect(contact.status).toBe("contacted");

    const { rows: after } = await pool.query(
      `SELECT status, notes FROM contact_messages WHERE id = $1`,
      [contactId]
    );
    expect(after).toHaveLength(1);
    expect(after[0].status).toBe("contacted");
    expect(after[0].notes).toBe("triage del happy-path");

    // 4) audit_logs: UPDATE con entity contact_message y actor admin
    const { rows: auditRows } = await pool.query(
      `SELECT id FROM audit_logs
       WHERE action_type = 'UPDATE' AND entity_name = 'contact_message'
         AND entity_id = $1 AND user_id = $2`,
      [contactId, adminId]
    );
    expect(auditRows.length).toBeGreaterThan(0);

    // 5) PATCH body vacío → 400 (al menos un campo, D5)
    const empty = await ctx!.patch(`/api/admin/contacts/${contactId}`, { data: {} });
    expect(empty.status()).toBe(400);
    expect(await empty.json()).toHaveProperty("error");

    // 6) PATCH id inexistente (uuid válido) → 404
    const missing = await ctx!.patch(
      "/api/admin/contacts/00000000-0000-0000-0000-000000000000",
      { data: { status: "closed" } }
    );
    expect(missing.status()).toBe(404);
  });
});
