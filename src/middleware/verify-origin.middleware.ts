import type { NextFunction, Request, Response } from "express";
import { ApiError } from "../utils/api-error";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

// Multi-tenant CSRF check: the page making a state-changing request must be served
// from the very host this request was resolved for (auth host or a tenant host).
export function verifyOrigin(req: Request, _res: Response, next: NextFunction) {
    if (SAFE_METHODS.has(req.method)) {
        return next(); // CSRF only matters for state-changing requests
    }

    // A real same-origin browser request always sends Origin or Referer.
    // Missing both, malformed, or pointing at another host are all rejected the same way.
    const source = req.headers.origin ?? req.headers.referer;
    if (!source) return next(new ApiError(403, "Invalid origin"));

    let sourceHost: string;
    try {
        sourceHost = new URL(source).hostname;
    } catch {
        return next(new ApiError(403, "Invalid origin"));
    }

    if (sourceHost !== req.hostname) {
        return next(new ApiError(403, "Invalid origin"));
    }

    next();
}
