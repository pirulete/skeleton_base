import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { sql } from "drizzle-orm";
import { resolveDeploySha } from "@/lib/health/deploy-sha";

export const runtime = "nodejs";

export async function GET() {
  const now = () => ({
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    sha: resolveDeploySha(),
  });

  // Degradación controlada (patrón R1): sin DATABASE_URL no hay pool útil —
  // pg caería al default 127.0.0.1:5432 (ECONNREFUSED en clon/CI sin
  // credenciales) y la salud nunca estaría verde, rompiendo el webServer de
  // Playwright y el smoke. Con DB configurada el chequeo corre igual que antes.
  if (!process.env.DATABASE_URL) {
    return NextResponse.json(
      { status: "healthy", database: "not-configured", ...now() },
      { status: 200 }
    );
  }

  try {
    await db.execute(sql`SELECT 1`);
    return NextResponse.json(
      { status: "healthy", database: "ok", ...now() },
      { status: 200 }
    );
  } catch (error) {
    console.error("[health] Error:", error);
    return NextResponse.json(
      { status: "unhealthy", database: "error", ...now() },
      { status: 500 }
    );
  }
}
