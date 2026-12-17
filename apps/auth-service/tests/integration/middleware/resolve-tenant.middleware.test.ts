import type { Request, Response } from "express";
import { describe, it, expect, vi } from "vitest";
import { env } from "../../../src/config/env";
import { resolveTenant } from "../../../src/middleware/resolve-tenant.middleware";
import { createOrg } from "../../../src/models/org.model";
import type { ApiError } from "../../../src/utils/api-error";
import { prisma } from "../../../src/utils/prisma";
import { get } from "../../helpers/http";

// setup.ts empties Postgres before each test

/** Runs the middleware for one host, the way Express would, and reports what it did. */
async function resolve(host: string) {
  const req = { hostname: host } as Request;
  const next = vi.fn();
  await resolveTenant(req, {} as Response, next);
  return { tenant: req.tenant, error: next.mock.calls[0]?.[0] as ApiError | undefined };
}

describe("resolveTenant", () => {
  it("resolves a slug subdomain to its organization", async () => {
    const acme = await createOrg({ type: "AGENCY", name: "Acme", slug: "acme" });

    const { tenant, error } = await resolve(`acme.${env.APP_APEX}`);

    expect(error).toBeUndefined();
    expect(tenant).toMatchObject({ id: acme.id, slug: "acme", path: "/acme" });
  });

  it("resolves a verified custom domain to its organization", async () => {
    const acme = await createOrg({ type: "AGENCY", name: "Acme", slug: "acme" });
    await prisma.domain.create({ data: { orgId: acme.id, hostname: "agency.test", status: "VERIFIED" } });

    const { tenant } = await resolve("agency.test");

    expect(tenant?.id).toBe(acme.id);
  });

  it("does not resolve a custom domain that is still pending", async () => {
    const acme = await createOrg({ type: "AGENCY", name: "Acme", slug: "acme" });
    await prisma.domain.create({ data: { orgId: acme.id, hostname: "agency.test", status: "PENDING" } });

    const { tenant, error } = await resolve("agency.test");

    expect(tenant).toBeUndefined();
    expect(error?.statusCode).toBe(404);
  });

  it("sets no tenant on the auth host", async () => {
    const { tenant, error } = await resolve(env.AUTH_HOST);

    expect(error).toBeUndefined();
    expect(tenant).toBeNull();
  });

  it("returns 404 for a slug that matches no organization", async () => {
    const { error } = await resolve(`ghost.${env.APP_APEX}`);
    expect(error?.statusCode).toBe(404);
  });

  it("returns 404 for an unrelated host, with no fallback tenant", async () => {
    await createOrg({ type: "AGENCY", name: "Acme", slug: "acme" });

    const { tenant, error } = await resolve("evil.example");

    expect(tenant).toBeUndefined();
    expect(error?.statusCode).toBe(404);
  });

  it("leaves /health reachable on a bare host with no tenant", async () => {
    await get("/health", "unknown.example").expect(200);
  });
});
