import { Badge } from "@/components/ui/badge";
import type { ContactStatus } from "@/lib/db/schema";

const STATUS_LABELS: Record<ContactStatus, string> = {
  new: "Nuevo",
  contacted: "Contactado",
  closed: "Cerrado",
};

/** Badge de estado de triage sobre el design system (components/ui/badge). */
export function ContactStatusBadge({ status }: { status: ContactStatus }) {
  const variant =
    status === "contacted" ? "default" : status === "closed" ? "outline" : "secondary";

  return <Badge variant={variant}>{STATUS_LABELS[status] ?? status}</Badge>;
}
