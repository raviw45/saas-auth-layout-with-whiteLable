import { env } from "../config/env";

// Names that must never become tenant subdomains (auth.<apex> is the login host)
export const RESERVED_SLUGS = new Set([
  "auth", "www", "api", "admin", "app", "mail", "static", "assets", "status", "help", "support",
]);

// 3–40 chars: lowercase letters, digits, hyphens; no hyphen at either end
const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;

export function slugProblem(slug: string): string | null {
  if (!SLUG_PATTERN.test(slug)) {
    return "Use 3-40 lowercase letters, digits or hyphens, not starting or ending with a hyphen";
  }
  if (RESERVED_SLUGS.has(slug) || `${slug}.${env.APP_APEX}` === env.AUTH_HOST) {
    return "This name is reserved";
  }
  return null;
}
