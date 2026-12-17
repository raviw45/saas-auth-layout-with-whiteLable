export type PermissionAction = "CREATE" | "READ" | "UPDATE" | "DELETE" | "MANAGE";
export type SubscriptionStatus = "TRIALING" | "ACTIVE" | "PAST_DUE" | "CANCELED";

// The claims contract lives in @platform/shared so every service reads the same shape.
export type { Claims } from "@platform/shared";
