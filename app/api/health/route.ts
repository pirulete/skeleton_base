import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { sql } from "drizzle-orm";
import { resolveDeploySha } from "@/lib/health/deploy-sha";

export const runtime = "nodejs";

export async function GET() {
  try {
    await db.execute(sql`SELECT 1`);
    return NextResponse.json(
      {
        status: "healthy",
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        sha: resolveDeploySha(),
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("[health] Error:", error);
    return NextResponse.json(
      {
        status: "unhealthy",
        timestamp: new Date().toISOString(),
        sha: resolveDeploySha(),
      },
      { status: 500 }
    );
  }
}
