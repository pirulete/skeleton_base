/**
 * Resuelve el SHA del commit desplegado para /api/health (identidad de deploy).
 *
 * - `||` (no `??`) para tratar `""` como ausente: un shim de env vacío no debe
 *   colarse al poll estricto de post-deploy.yml (compara contra `github.sha`).
 * - Sin literal `"dev"`: rompería la semántica del poll (nunca matchearía).
 * - Env inyectable → unit test sin tocar `process.env` (patrón de
 *   `lib/marketing/domain-settings.ts`).
 */
export function resolveDeploySha(
  env: Record<string, string | undefined> = process.env
): string | null {
  return env.VERCEL_GIT_COMMIT_SHA || env.VERCEL_GIT_COMMIT_ID || null;
}
