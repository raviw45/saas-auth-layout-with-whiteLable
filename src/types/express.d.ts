import type { Role } from "./user";
import type { Organization, OrgRole } from "./org";
import type { Claims } from "./authz";

declare global {
  namespace Express {
    interface Request {
      transactionId: string; // set first thing by transactionIdMiddleware
      user?: { sub: string; email: string; role: Role; org: string; orgRole: OrgRole; sv: number };
      claims?: Claims; // set by loadClaims
      tenant?: Organization | null; // set by resolveTenant; null on the auth host
    }
  }
}
export {};
