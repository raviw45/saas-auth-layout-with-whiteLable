import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { ApiError } from "./api-error";

// ---- the contract every service agrees on

export interface Claims {
  sub: string; // user id
  org: string; // org this request is for
  orgPath: string; // for subtree checks, e.g. "/acme/acme-west"
  orgRole: string; // coarse membership role
  permissions: string[]; // "module.resource.action", MANAGE already expanded
  modules: string[]; // module keys the org may use right now
  sv: number; // session version
  av: number; // authorization version
}

declare global {
  namespace Express {
    interface Request {
      transactionId: string;
      claims?: Claims;
    }
  }
}

export const CLAIMS_HEADER = "x-internal-claims";
export const CLAIMS_SIG_HEADER = "x-internal-sig";
export const CLAIMS_TS_HEADER = "x-internal-ts";
export const CLAIMS_MAX_AGE_MS = 60_000;

// ---- signing (gateway side)

const mac = (secret: string, ts: string, method: string, body: string) =>
  createHmac("sha256", secret).update(`${ts}.${method.toUpperCase()}.${body}`).digest("hex");

// Headers the gateway attaches to a proxied request. Bound to the HTTP method and a timestamp,
// so a captured header set cannot be replayed later or on a different verb.
export function signClaims(claims: Claims, secret: string, method: string, now = Date.now()) {
  const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const ts = String(now);
  return { [CLAIMS_HEADER]: body, [CLAIMS_TS_HEADER]: ts, [CLAIMS_SIG_HEADER]: mac(secret, ts, method, body) };
}

// ---- verifying (every downstream service)

export function verifyClaims(headers: Record<string, string | string[] | undefined>, secret: string, method: string, now = Date.now()): Claims {
  const one = (name: string) => (Array.isArray(headers[name]) ? headers[name][0] : (headers[name] as string | undefined));
  const body = one(CLAIMS_HEADER);
  const ts = one(CLAIMS_TS_HEADER);
  const sig = one(CLAIMS_SIG_HEADER);
  if (!body || !ts || !sig) throw new ApiError(401, "Not authenticated");

  const expected = Buffer.from(mac(secret, ts, method, body));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) throw new ApiError(401, "Not authenticated");
  if (!Number.isFinite(Number(ts)) || Math.abs(now - Number(ts)) > CLAIMS_MAX_AGE_MS) throw new ApiError(401, "Not authenticated");

  const claims = JSON.parse(Buffer.from(body, "base64url").toString()) as Claims;
  if (typeof claims.sub !== "string" || typeof claims.org !== "string" || !Array.isArray(claims.permissions) || !Array.isArray(claims.modules)) {
    throw new ApiError(401, "Not authenticated");
  }
  return claims;
}

// First middleware of a domain service: only requests that went through the gateway get past.
export const claimsVerifier = (secret: string) => (req: Request, _res: Response, next: NextFunction) => {
  try {
    req.claims = verifyClaims(req.headers, secret, req.method);
    next();
  } catch (err) {
    next(err instanceof ApiError ? err : new ApiError(401, "Not authenticated"));
  }
};

// ---- route gates

export const hasPermission = (granted: readonly string[], required: string) => granted.includes(required);

// requires("hotel.booking.create"): checks the permission KEY, never a role name
export const requires = (permission: string) => (req: Request, _res: Response, next: NextFunction) => {
  if (!req.claims || !hasPermission(req.claims.permissions, permission)) {
    return next(new ApiError(403, "You do not have permission to do this"));
  }
  next();
};

// requiresModule("hotel"): the coarse "has this org bought the module" check
export const requiresModule = (module: string) => (req: Request, _res: Response, next: NextFunction) => {
  if (!req.claims?.modules.includes(module)) return next(new ApiError(403, "Your plan does not include this module"));
  next();
};
