import type { NextFunction, Request, Response } from "express";
import type { ZodType } from "zod";

type Source = "body" | "params";

export function validate(schema: ZodType, source: Source = "body") {
    return (req: Request, res: Response, next: NextFunction) => {
        const result = schema.safeParse(req[source]);
        if (!result.success) {
            return res.status(400).json({
                message: `Invalid request ${source}`,
                errors: result.error.flatten().fieldErrors,
            });
        }
        // Only the body is replaced: it may carry defaults and trimmed values.
        // Params are just checked; they are plain strings either way.
        if (source === "body") req.body = result.data;
        next();
    };
}
