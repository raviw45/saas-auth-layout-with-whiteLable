import type { NextFunction, Request, Response } from "express";
import { ApiError } from "../utils/api-error";
import { getClaims } from "../service/claims.service";

// Resolves what the signed-in user may do at this tenant. Runs after authenticate.
// The same object is what a gateway would sign and forward to downstream services.
export async function loadClaims(req: Request, _res: Response, next: NextFunction) {
  try {
    if (!req.user || !req.tenant) throw new ApiError(401, "Not authenticated");
    const claims = await getClaims(req.user.sub, req.tenant);
    if (!claims) throw new ApiError(401, "Not authenticated");
    req.claims = claims;
    next();
  } catch (err) {
    next(err);
  }
}
