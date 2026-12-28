import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { guardAdmin } from "@/lib/auth/admin-guard";
import { broadcastSchema } from "@/lib/validations/notifications";
import { createNotification } from "@/lib/db/queries/notifications";
import { getUsersByEmails } from "@/lib/db/queries/users";
import { getActiveForBroadcast } from "@/lib/db/queries/push";
import { sendBulkPushTracked, type PushPayload } from "@/lib/push/sender";
import {
  auditPushBroadcastSent,
  extractRequestContext,
} from "@/lib/audit/helpers";

export const runtime = "nodejs";

/**
 * POST /api/admin/notifications/broadcast — envío manual desde el back-office
 * (fix Fase 2.7). Guard `notifications.manage` + auditoría obligatoria.
 *
 * Dos modos:
 *  - `targetUserIds` (1..100): inbox-first (filas en `notifications`) + push a
 *    las suscripciones activas de esos usuarios — cubre 1:1 y grupos.
 *  - `scope: "subscribers"`: push-only a TODAS las suscripciones activas, sin
 *    filas inbox (un broadcast masivo no debe insertar N filas de golpe).
 */
export async function POST(request: NextRequest) {
  try {
    const session = await auth();
    const guardError = guardAdmin(session, "notifications.manage");
    if (guardError) return guardError;

    const body = broadcastSchema.parse(await request.json());
    const { ipAddress, userAgent } = extractRequestContext(request);
    const actorId = session!.user.id as string;

    const payload: PushPayload = {
      title: body.title,
      body: body.body ?? "",
      url: body.ctaUrl,
    };

    // Resolución de destinatarios: ids directos o emails (una sola query).
    let targetIds: string[] = body.targetUserIds ?? [];
    let unmatched = 0;
    if (!targetIds.length && body.targetEmails?.length) {
      const resolved = await getUsersByEmails(body.targetEmails);
      unmatched = body.targetEmails.length - resolved.length;
      targetIds = resolved.map((user) => user.id);
      // Sin destinatarios NO se cae al modo masivo: un email tipeado jamás
      // debe convertirse en un broadcast a todos los suscriptores.
      if (!targetIds.length) {
        return NextResponse.json(
          { error: "Ningún email coincide con un usuario registrado" },
          { status: 400 }
        );
      }
    }

    let recipients = 0;
    let created = 0;
    let pushSent = 0;
    let pushFailed = 0;
    let mode: "targets" | "subscribers";

    if (targetIds.length) {
      mode = "targets";
      recipients = targetIds.length;

      for (const userId of targetIds) {
        const row = await createNotification({
          userId,
          type: body.type,
          title: body.title,
          body: body.body,
          category: body.category,
          priority: body.priority,
          ctaUrl: body.ctaUrl,
          ctaLabel: body.ctaLabel,
          metadata: { broadcast: true, actorId },
        });
        if (row) created += 1;
      }

      const push = await sendBulkPushTracked(targetIds, payload);
      pushSent = push.sent;
      pushFailed = push.failed;
    } else {
      mode = "subscribers";
      const subs = await getActiveForBroadcast();
      recipients = subs.length;
      const push = await sendBulkPushTracked(subs, payload);
      pushSent = push.sent;
      pushFailed = push.failed;
    }

    // Auditoría post-resultado (entityId sintético: no hay tabla de broadcasts;
    // el detalle vive en newValues/metadata).
    await auditPushBroadcastSent(
      `broadcast-${Date.now()}`,
      { sentTo: pushSent, failed: pushFailed, title: body.title },
      { userId: actorId, ipAddress, userAgent, actorRole: session!.user.role }
    );

    return NextResponse.json(
      { mode, recipients, created, pushSent, pushFailed, unmatched },
      { status: 200 }
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Datos inválidos", details: error.issues },
        { status: 400 }
      );
    }
    console.error("[admin/notifications/broadcast] Error:", error);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
}
