import { z } from "zod";
import { env } from "../../config/env";

// Names that must never become tenant subdomains (auth.<apex> is the login host)
export const RESERVED_SLUGS = new Set([
  "auth", "www", "api", "admin", "app", "mail", "static", "assets", "status", "help", "support",
]);

// 3–40 chars: lowercase letters, digits, hyphens; no hyphen at either end
const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;

// One DNS label: 1–63 chars, no hyphen at either end
const LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function slugProblem(slug: string): string | null {
  if (!SLUG_PATTERN.test(slug)) {
    return "Use 3-40 lowercase letters, digits or hyphens, not starting or ending with a hyphen";
  }
  if (RESERVED_SLUGS.has(slug) || `${slug}.${env.APP_APEX}` === env.AUTH_HOST) {
    return "This name is reserved";
  }
  return null;
}

export function normalizeHostname(input: string): string {
  return input.trim().toLowerCase().replace(/\.$/, ""); // "Agency.COM." -> "agency.com"
}

export function hostnameProblem(host: string): string | null {
  if (host.length > 253) return "Domain name is too long";

  const labels = host.split(".");
  if (labels.length < 2 || !labels.every((label) => LABEL_PATTERN.test(label))) {
    return "Enter a valid domain name like app.example.com";
  }
  if (/^\d+$/.test(labels[labels.length - 1] ?? "")) {
    return "IP addresses cannot be used as custom domains";
  }
  if (host === env.APP_APEX || host.endsWith(`.${env.APP_APEX}`) || host === env.AUTH_HOST) {
    return "Platform domains cannot be added as custom domains";
  }
  return null;
}

// Zod wrappers so route schemas can reuse the same rules
export const slugSchema = z.string().superRefine((value, ctx) => {
  const problem = slugProblem(value);
  if (problem) ctx.addIssue({ code: "custom", message: problem });
});

export const hostnameSchema = z
  .string()
  .transform(normalizeHostname)
  .superRefine((value, ctx) => {
    const problem = hostnameProblem(value);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });
