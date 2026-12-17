import type { PermissionAction } from "../types/authz";

export const ACTIONS: PermissionAction[] = ["CREATE", "READ", "UPDATE", "DELETE", "MANAGE"];

// "hotel.booking.create"
export const permissionKey = (moduleKey: string, resourceKey: string, action: PermissionAction) =>
  `${moduleKey}.${resourceKey}.${action.toLowerCase()}`;

export function hasPermission(granted: readonly string[], required: string): boolean {
  return granted.includes(required);
}

// "/acme/west/peak" -> ["/acme", "/acme/west", "/acme/west/peak"], root first
export function ancestorPaths(path: string): string[] {
  const parts = path.split("/").filter(Boolean);
  return parts.map((_, i) => "/" + parts.slice(0, i + 1).join("/"));
}
