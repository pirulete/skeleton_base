import Link from "next/link"

export default function HomePage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 px-6 text-center">
      <h1 className="text-4xl font-bold">Página Pública</h1>
      <p className="max-w-md text-muted-foreground">
        Esta es la parte pública del proyecto. Áreas autenticadas viven en /dashboard y el
        back-office en /admin.
      </p>
      <div className="flex gap-4">
        <Link
          href="/login"
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
        >
          Iniciar sesión
        </Link>
        <Link
          href="/register"
          className="rounded-md border border-border px-4 py-2 text-sm font-medium"
        >
          Registrarse
        </Link>
      </div>
    </main>
  )
}
