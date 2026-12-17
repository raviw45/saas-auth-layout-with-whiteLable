import type { Request, Response, NextFunction } from "express";
import { ApiError } from "../utils/api-error";
import { verifyAccessToken } from "../service/token.service";
import { ACCESS_TOKEN_COOKIE } from "../utils/cookies";
import { logger } from "../utils/logger";
import { getSessionVersion } from "../service/session.service";

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = req.cookies?.[ACCESS_TOKEN_COOKIE];
    if (!token) {
      throw new ApiError(401, "Not authenticated");
    }

    const payload = await verifyAccessToken(token);
    if (!req.tenant || payload.org !== req.tenant.id) {
        logger.warn({ sub: payload.sub, tokenOrg: payload.org, hostOrg: req.tenant?.id ?? null }, "token/host org mismatch");
        throw new ApiError(401, "Not authenticated");
    }
    if(payload.sv !== await getSessionVersion(payload.sub)){
        throw new ApiError(401,"Not authenticated!");
    }
    req.user = { sub: payload.sub, email: payload.email, role: payload.role, org: payload.org, orgRole: payload.orgRole, sv: payload.sv };
    next();
  } catch {
    // One generic message for every failure reason — missing cookie, expired,
    // tampered signature, wrong issuer/audience all look identical from outside.
    next(new ApiError(401, "Not authenticated"));
  }
}
