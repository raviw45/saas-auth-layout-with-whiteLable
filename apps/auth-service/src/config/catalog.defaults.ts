import type { PermissionAction } from "../types/authz";

// Platform catalog every install starts with. Seeded idempotently by seedCatalog().
// Business modules (hotel, admissions...) are NOT listed here: a superadmin creates them
// through the API, so this file is the only thing that ships with the auth layer itself.

// Core modules are on for every org whatever the plan: an org must be able to manage roles and
// pay for a plan before it has bought anything.
export const CORE_MODULES = [
  {
    key: "platform",
    name: "Platform",
    description: "Roles and access management inside an organization",
    resources: [{ key: "role", name: "Roles" }],
  },
  {
    key: "billing",
    name: "Billing",
    description: "Buying plans and viewing payments. Paying needs billing.subscription.manage (Owner/Admin).",
    resources: [
      { key: "subscription", name: "Subscriptions" },
      { key: "payment", name: "Payments" },
    ],
  },
];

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
