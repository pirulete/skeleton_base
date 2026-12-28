import { cn } from "@/lib/utils"

/**
 * Avatar de usuario (fix Fase 2.5): imagen si existe, si no iniciales.
 * Sin dependencias — puro `<img>` + fallback tipográfico.
 */
export function UserAvatar({
  src,
  name,
  size = 96,
  className,
}: {
  src?: string | null
  name: string
  size?: number
  className?: string
}) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("")

  if (src) {
    return (
      // URL externa de Vercel Blob: <img> simple (no pasa por next/image sin
      // remotePatterns configurado para el host del store).
      <img
        src={src}
        alt={`Foto de ${name}`}
        width={size}
        height={size}
        className={cn("rounded-full object-cover", className)}
        style={{ width: size, height: size }}
        data-testid="user-avatar"
      />
    )
  }

  return (
    <span
      aria-label={name}
      role="img"
      className={cn(
        "inline-flex items-center justify-center rounded-full bg-muted font-medium text-muted-foreground",
        className
      )}
      style={{ width: size, height: size, fontSize: Math.round(size / 2.6) }}
      data-testid="user-avatar-fallback"
    >
      {initials || "?"}
    </span>
  )
}
