// These checks only decide what the UI shows; Postgres policies are the real gate.
export type Role = "player" | "organizer" | "admin";

export function canOrganize(roles: readonly Role[]): boolean {
  return roles.includes("organizer") || roles.includes("admin");
}

export function isAdmin(roles: readonly Role[]): boolean {
  return roles.includes("admin");
}
