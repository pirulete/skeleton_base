/**
 * API tests — broadcast/recent/delete de notificaciones (fix Fase 2.7).
 *
 * Guards (sin DB): 401 en los 3 endpoints.
 * Guards (SQL real): 403 con rol USER, 400 sin modo, 400 emails sin usuario,
 *                    404 id inexistente.
 * Happy-path (SQL real): broadcast → fila en notifications → recent la lista
 *                    → delete la borra y audita NOTIFICATION_DELETED.
 * Skips ambientales documentados (convención Fase B/O6).
 * @group api
 */
import { test, expect, request as pwRequest } from "@playwright/test";
import {
  BASE_URL,
  createUser,
  deleteUserByEmail,
  getPool,
} from "../marketing/helpers";

const HAS_DB = Boolean(process.env.DATABASE_URL);
const PASSWORD = "TestPass123!";

let serverProbe: Promise<boolean> | null = null;
function serverUp(): Promise<boolean> {
  if (!serverProbe) {
    serverProbe = fetch(`${BASE_URL}/api/auth/csrf`, { signal: AbortSignal.timeout(2500) })
      .then((res) => res.ok)
      .catch(() => false);
  }
  return serverProbe;
}

async function authedContext(email: string, ipSeed: number) {
  const ctx = await pwRequest.newContext({
    baseURL: BASE_URL,
    extraHTTPHeaders: { "x-forwarded-for": `10.93.${ipSeed % 255}.${(ipSeed % 200) + 10}` },
  });
  const csrf = await ctx.get("/api/auth/csrf");
  const { csrfToken } = await csrf.json();
  const res = await ctx.post("/api/auth/callback/credentials", {
    form: { csrfToken, email, password: PASSWORD, redirect: "false" },
  });
  if (!res.ok() && res.status() !== 302) throw new Error(`signIn falló (${res.status()})`);
  return ctx;
}

test.describe("Notificaciones admin — guards sin sesión", () => {
  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("POST /broadcast sin sesión → 401", async () => {
    const ctx = await pwRequest.newContext({ baseURL: BASE_URL });
    try {
      const res = await ctx.post("/api/admin/notifications/broadcast", {
        data: { title: "x", scope: "subscribers" },
      });
      expect(res.status()).toBe(401);
    } finally {
      await ctx.dispose();
    }
  });

  test("GET /recent sin sesión → 401", async () => {
    const ctx = await pwRequest.newContext({ baseURL: BASE_URL });
    try {
      expect((await ctx.get("/api/admin/notifications/recent")).status()).toBe(401);
    } finally {
      await ctx.dispose();
    }
  });

  test("DELETE /[id] sin sesión → 401", async () => {
    const ctx = await pwRequest.newContext({ baseURL: BASE_URL });
    try {
      const res = await ctx.delete(
        "/api/admin/notifications/00000000-0000-0000-0000-000000000000"
      );
      expect(res.status()).toBe(401);
    } finally {
      await ctx.dispose();
    }
  });
});

test.describe("Notificaciones admin — guards con sesión (SQL real)", () => {
  test.skip(!HAS_DB, "Requiere DATABASE_URL (crear sesiones reales)");

  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("403 con rol USER (capability notifications.manage)", async () => {
    const email = `notif-user-${Date.now()}@test.local`;
    await createUser({ role: "USER", email, password: PASSWORD });
    const ctx = await authedContext(email, Date.now() % 1000);
    try {
      const res = await ctx.post("/api/admin/notifications/broadcast", {
        data: { title: "x", scope: "subscribers" },
      });
      expect(res.status()).toBe(403);
    } finally {
      await ctx.dispose();
      await deleteUserByEmail(email).catch(() => undefined);
    }
  });

  test("400 sin ningún modo de destinatarios", async () => {
    const email = `notif-admin-${Date.now()}@test.local`;
    await createUser({ role: "ADMIN", email, password: PASSWORD });
    const ctx = await authedContext(email, (Date.now() % 1000) + 1);
    try {
      const res = await ctx.post("/api/admin/notifications/broadcast", {
        data: { title: "Sin destinatarios" },
      });
      expect(res.status()).toBe(400);
      expect((await res.json()).error).toBe("Datos inválidos");
    } finally {
      await ctx.dispose();
      await deleteUserByEmail(email).catch(() => undefined);
    }
  });

  test("400 si NINGÚN email coincide con un usuario (nunca cae al modo masivo)", async () => {
    const email = `notif-admin2-${Date.now()}@test.local`;
    await createUser({ role: "ADMIN", email, password: PASSWORD });
    const ctx = await authedContext(email, (Date.now() % 1000) + 2);
    try {
      const res = await ctx.post("/api/admin/notifications/broadcast", {
        data: { title: "Broadcast", targetEmails: [`ghost-${Date.now()}@nobody.test`] },
      });
      expect(res.status()).toBe(400);
      expect((await res.json()).error).toContain("Ningún email");
    } finally {
      await ctx.dispose();
      await deleteUserByEmail(email).catch(() => undefined);
    }
  });

  test("404 al eliminar una notificación inexistente", async () => {
    const email = `notif-admin3-${Date.now()}@test.local`;
    await createUser({ role: "ADMIN", email, password: PASSWORD });
    const ctx = await authedContext(email, (Date.now() % 1000) + 3);
    try {
      const res = await ctx.delete(
        "/api/admin/notifications/00000000-0000-0000-0000-000000000000"
      );
      expect(res.status()).toBe(404);
    } finally {
      await ctx.dispose();
      await deleteUserByEmail(email).catch(() => undefined);
    }
  });
});

test.describe("Notificaciones admin — happy-path (SQL real)", () => {
  test.skip(!HAS_DB, "Requiere DATABASE_URL (SQL real contra NeonDB)");

  test.beforeEach(async () => {
    test.skip(!(await serverUp()), `Servidor no disponible en ${BASE_URL}`);
  });

  test("broadcast por email → fila en notifications → recent la lista → delete la borra y audita", async () => {
    const adminEmail = `notif-happy-admin-${Date.now()}@test.local`;
    const targetEmail = `notif-happy-target-${Date.now()}@test.local`;
    await createUser({ role: "ADMIN", email: adminEmail, password: PASSWORD });
    await createUser({ role: "USER", email: targetEmail, password: PASSWORD });
    const ctx = await authedContext(adminEmail, (Date.now() % 1000) + 4);

    try {
      // 1) Broadcast en modo targets por email → inbox-first
      const broadcast = await ctx.post("/api/admin/notifications/broadcast", {
        data: {
          title: "Promo de prueba",
          body: "20% de descuento",
          category: "marketing",
          priority: "P2",
          targetEmails: [targetEmail],
        },
      });
      expect(broadcast.status()).toBe(200);
      const result = await broadcast.json();
      expect(result.mode).toBe("targets");
      expect(result.recipients).toBe(1);
      expect(result.created).toBe(1);

      // 2) Fila real en DB, dirigida al usuario correcto
      const { rows } = await getPool().query(
        `SELECT n.id, n.title, n.category, u.email
           FROM notifications n JOIN users u ON u.id = n.user_id
          WHERE n.title = $1 AND u.email = $2`,
        ["Promo de prueba", targetEmail.toLowerCase()]
      );
      expect(rows).toHaveLength(1);
      expect(rows[0].category).toBe("marketing");
      const notificationId: string = rows[0].id;

      // 3) GET /recent la lista (excluye borradas)
      const recent = await ctx.get("/api/admin/notifications/recent?limit=50");
      expect(recent.status()).toBe(200);
      const list = await recent.json();
      expect(list.total).toBeGreaterThanOrEqual(1);
      expect(
        list.notifications.some(
          (n: { id: string; userEmail: string | null }) =>
            n.id === notificationId && n.userEmail === targetEmail.toLowerCase()
        )
      ).toBe(true);

      // 4) DELETE la retira y audita NOTIFICATION_DELETED
      const del = await ctx.delete(`/api/admin/notifications/${notificationId}`);
      expect(del.status()).toBe(200);

      const { rows: after } = await getPool().query(
        `SELECT id FROM notifications WHERE id = $1`,
        [notificationId]
      );
      expect(after).toHaveLength(0);

      const audit = await getPool().query(
        `SELECT action_type, entity_id FROM audit_logs
          WHERE action_type = 'NOTIFICATION_DELETED' AND entity_id = $1`,
        [notificationId]
      );
      expect(audit.rows).toHaveLength(1);
    } finally {
      await ctx.dispose();
      await getPool()
        .query(`DELETE FROM notifications WHERE title = 'Promo de prueba'`)
        .catch(() => undefined);
      await deleteUserByEmail(adminEmail).catch(() => undefined);
      await deleteUserByEmail(targetEmail).catch(() => undefined);
    }
  });
});
