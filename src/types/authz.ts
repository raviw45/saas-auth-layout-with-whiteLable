export type PermissionAction = "CREATE" | "READ" | "UPDATE" | "DELETE" | "MANAGE";
export type SubscriptionStatus = "TRIALING" | "ACTIVE" | "PAST_DUE" | "CANCELED";

// Everything a downstream service needs to answer "may this user do X here?".
// Built once per request by the gateway (or loadClaims in this app) and passed along signed.
export interface Claims {
  sub: string; // user id
  org: string; // org this request is for
  orgPath: string; // for subtree checks, e.g. "/acme/acme-west"
  orgRole: string; // coarse membership role, kept for compatibility
  permissions: string[]; // "module.resource.action", MANAGE already expanded
  modules: string[]; // module keys this org may use right now
  sv: number; // session version
  av: number; // authorization version
}
