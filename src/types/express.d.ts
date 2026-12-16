import type { Role } from "./user";
import type { Organization, OrgRole } from "./org";

declare global {
  namespace Express {
    interface Request {
      transactionId: string; // set first thing by transactionIdMiddleware
      user?: { sub: string; email: string; role: Role; org: string; orgRole: OrgRole };
      tenant?: Organization | null; // set by resolveTenant; null on the auth host
    }
  }
}
export {};
