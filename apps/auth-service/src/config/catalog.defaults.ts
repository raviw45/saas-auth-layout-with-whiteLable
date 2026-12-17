import type { PermissionAction } from "../types/authz";

// Platform catalog every install starts with. Seeded idempotently by seedCatalog().
// Business modules (hotel, admissions...) are NOT listed here: a superadmin creates them
// through the API, so this file is the only thing that ships with the auth layer itself.

export const CORE_MODULE = {
  key: "platform",
  name: "Platform",
  description: "Roles and access management inside an organization",
  resources: [{ key: "role", name: "Roles" }],
};

interface TemplateDefault {
  key: string;
  name: string;
  description: string;
  isWildcard: boolean;
  // granted on every resource of every enabled module, including modules added later
  baseActions: PermissionAction[];
}

// Cloned into every new org as locked "system" roles. Keys match Membership roles
// (OWNER, ADMIN, MANAGER, MEMBER) so a membership gets the matching role automatically.
export const SYSTEM_TEMPLATES: TemplateDefault[] = [
  { key: "OWNER", name: "Owner", description: "Everything in every enabled module", isWildcard: true, baseActions: [] },
  { key: "ADMIN", name: "Admin", description: "Everything in every enabled module", isWildcard: true, baseActions: [] },
  { key: "MANAGER", name: "Manager", description: "Create, read and update; no delete", isWildcard: false, baseActions: ["CREATE", "READ", "UPDATE"] },
  { key: "MEMBER", name: "Member", description: "Read only", isWildcard: false, baseActions: ["READ"] },
];
