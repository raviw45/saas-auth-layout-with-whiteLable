import type { NextFunction, Request, Response } from "express";
import { ApiError } from "../utils/api-error";
import { hasPermission } from "../utils/permissions";

// Route-level gate: requires("hotel.booking.create"). Needs loadClaims before it.
// Checks the permission KEY, never a role name, so roles can be renamed and recomposed freely.
export function requires(permission: string) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.claims || !hasPermission(req.claims.permissions, permission)) {
      return next(new ApiError(403, "You do not have permission to do this"));
    }
    next();
  };
}
