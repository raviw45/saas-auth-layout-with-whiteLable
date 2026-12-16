import type { NextFunction, Request, Response } from "express";
import type { ZodType } from "zod";

// Which parts of the request to check. Pass only the ones you need.
type RequestSchemas = {
  body?: ZodType;
  params?: ZodType;
  query?: ZodType;
};

// Checks the request against Zod rules before it reaches the controller.
// If something is wrong, Zod throws a ZodError and the global error handler sends a 400.
// If everything is fine, the cleaned values (trimmed, defaults filled in) replace the originals.
//
// Usage: router.post("/login", validate({ body: loginSchema }), login);
export const validate =
  (schemas: RequestSchemas) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    if (schemas.body) {
      req.body = schemas.body.parse(req.body ?? {});
    }

    if (schemas.params) {
      req.params = schemas.params.parse(req.params) as Request["params"];
    }

    // In Express 5, req.query is read-only, so we replace it this way.
    if (schemas.query) {
      Object.defineProperty(req, "query", {
        value: schemas.query.parse(req.query),
        writable: true,
        enumerable: true,
        configurable: true,
      });
    }

    next();
  };
