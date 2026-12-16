import type { NextFunction, Request, Response } from "express";
import { AppError } from "../errors/AppError";
import { hasAtLeast } from "../modules/org/authorize";
import type { OrgRole } from "../types/org";

// Cheap first gate: the caller's role at the CURRENT tenant, straight from the token.
// The service still checks the exact target org with a fresh database lookup.
export function requireOrgRole(min: OrgRole) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user || !hasAtLeast(req.user.orgRole, min)) {
      return next(new AppError(403, "You do not have permission to do this"));
    }
    next();
  };
}

