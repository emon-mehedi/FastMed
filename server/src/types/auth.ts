export const APP_ROLES = ["patient", "doctor", "clinic_admin", "admin"] as const;
export type AppRole = (typeof APP_ROLES)[number];

export function isAppRole(value: unknown): value is AppRole {
  return typeof value === "string" && (APP_ROLES as readonly string[]).includes(value);
}

export interface AuthenticatedUser {
  id: string;
  email?: string;
  name?: string;
  role: AppRole;
}

export interface AuthContext {
  token: string;
  user: AuthenticatedUser;
}
