import type { Request } from "express";
import { createProxyMiddleware } from "http-proxy-middleware";
import { CLAIMS_HEADER, CLAIMS_SIG_HEADER, CLAIMS_TS_HEADER, signClaims } from "@platform/shared";
import { env } from "./env";

// Headers a client could use to impersonate the gateway or the original host
const STRIP = ["cookie", CLAIMS_HEADER, CLAIMS_SIG_HEADER, CLAIMS_TS_HEADER, "x-internal-key", "x-forwarded-host", "x-forwarded-proto", "x-forwarded-for"];

// Public traffic that the auth service answers itself (login, sessions, org and platform admin).
// It authenticates these requests on its own, so the gateway just forwards them as they are.
// Mounted at the root with pathFilter (not app.use("/auth", ...)) so Express does not strip the prefix:
// the auth service expects the full /auth/login path.
export const toAuthService = createProxyMiddleware({
  target: env.AUTH_SERVICE_URL,
  changeOrigin: false,
  pathFilter: ["/auth/**", "/orgs/**", "/platform/**"],
});

// Traffic for a domain service: the user's cookie never leaves the gateway; what goes downstream is
// the resolved claims, signed so only the gateway can have produced them.
export function toDomainService(target: string) {
  return createProxyMiddleware({
    target,
    changeOrigin: false,
    on: {
      proxyReq(proxyReq, req) {
        for (const h of STRIP) proxyReq.removeHeader(h);
        const claims = (req as Request).claims;
        if (!claims) {
          proxyReq.destroy(new Error("claims missing: introspect must run before the proxy"));
          return;
        }
        proxyReq.setHeader("x-transaction-id", (req as Request).transactionId);
        for (const [name, value] of Object.entries(signClaims(claims, env.INTERNAL_SIGNING_SECRET, req.method ?? "GET"))) {
          proxyReq.setHeader(name, value);
        }
      },
    },
  });
}

// Payment-provider webhooks: no user, no claims. The provider authenticates itself with a signature
// over the raw body, which the billing service verifies. Cookies and internal headers are still stripped.
export function toWebhookReceiver(target: string) {
  return createProxyMiddleware({
    target,
    changeOrigin: false,
    on: {
      proxyReq(proxyReq) {
        for (const h of STRIP) proxyReq.removeHeader(h);
      },
    },
  });
}
