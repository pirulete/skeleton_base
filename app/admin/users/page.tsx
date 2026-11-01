import { validateAdmin } from "@/lib/auth/admin-guard";
import { listUsers } from "@/lib/db/queries/users";
import { UsersTable } from "@/components/admin/users/users-table";

/**
 * /admin/users — gestión de usuarios (capability `users.manage`, solo
 * SUPER_ADMIN; el page guard redirige al resto a /dashboard).
 * Server component: guard + fetch inicial con SQL real; la tabla es client.
 */
export default async function AdminUsersPage() {
  await validateAdmin("users.manage");
  const { users, total } = await listUsers({ limit: 50, offset: 0 });

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 md:px-6">
      <div>
        <h1 className="text-2xl font-bold">Usuarios</h1>
        <p className="text-sm text-muted-foreground">
          Gestión de usuarios: creación con contraseña temporal, roles y bloqueo
        </p>
      </div>
      <UsersTable initialUsers={users} initialTotal={total} />
    </div>
  );
}
