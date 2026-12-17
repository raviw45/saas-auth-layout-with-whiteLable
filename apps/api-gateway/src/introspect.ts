import { request } from "node:http";
import { request as secureRequest } from "node:https";
import type { NextFunction, Request, Response } from "express";
import { ApiError, type ApiResponse, type Claims } from "@platform/shared";
import { env } from "./env";

// Asks the auth service who this request is and what they may do. The user's Host and Cookie are
// forwarded untouched (the auth service resolves the tenant from Host and the session from the cookie);
// the gateway adds the internal key proving the call comes from inside.
function callAuthService(req: Request): Promise<{ status: number; body: string }> {
  const url = new URL("/internal/introspect", env.AUTH_SERVICE_URL);
  const send = url.protocol === "https:" ? secureRequest : request;
  return new Promise((resolve, reject) => {
    const out = send(
      url,
      {
        method: "GET",
        timeout: 3000,
        headers: {
          host: req.headers.host ?? "",
          cookie: req.headers.cookie ?? "",
          "x-internal-key": env.INTERNAL_SERVICE_KEY,
          "x-transaction-id": req.transactionId,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode ?? 502, body: Buffer.concat(chunks).toString() }));
      },
    );
    out.on("timeout", () => out.destroy(new Error("auth service timed out")));
    out.on("error", reject);
    out.end();
  });
}

export async function introspect(req: Request, _res: Response, next: NextFunction) {
  try {
    const { status, body } = await callAuthService(req);
    if (status === 401 || status === 404) throw new ApiError(401, "Not authenticated");
    if (status !== 200) throw new ApiError(502, "Auth service unavailable");
    const claims = (JSON.parse(body) as ApiResponse<Claims>).response;
    if (!claims) throw new ApiError(401, "Not authenticated");
    req.claims = claims;
    next();
  } catch (err) {
    next(err instanceof ApiError ? err : new ApiError(502, "Auth service unavailable"));
  }
}
