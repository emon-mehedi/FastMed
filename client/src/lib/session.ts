/** Reads the canonical role from the Better Auth client session for UI gating only. */
export function getSessionRole(session: unknown): string | null {
  if (typeof session !== "object" || session === null) return null;
  const user = (session as { user?: unknown }).user;
  if (typeof user !== "object" || user === null) return null;
  const role = (user as { role?: unknown }).role;
  return typeof role === "string" ? role : null;
}
