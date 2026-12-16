import { describe, it, expect } from "vitest";
import { env } from "../../../src/config/env";
import { prisma } from "../../../src/utils/prisma";
import { buildOrigin, createOrg, resolvePrimaryHost } from "../../../src/models/org.model";

// setup.ts empties Postgres and Redis before each test

describe("createOrg", () => {
  it("makes a root agency its own root", async () => {
    const acme = await createOrg({ type: "AGENCY", name: "Acme", slug: "acme" });

    expect(acme).toMatchObject({ parentId: null, path: "/acme", depth: 0, rootOrgId: acme.id });
  });

  it("derives path, depth and rootOrgId from the parent, down the tree", async () => {
    const acme = await createOrg({ type: "AGENCY", name: "Acme", slug: "acme" });
    const west = await createOrg({ type: "BRANCH", name: "West", slug: "acme-west", parentId: acme.id });
    const peak = await createOrg({ type: "SUBAGENCY", name: "Peak", slug: "peak", parentId: west.id, isWhiteLabel: true });

    expect(west).toMatchObject({ path: "/acme/acme-west", depth: 1, rootOrgId: acme.id });
    expect(peak).toMatchObject({ path: "/acme/acme-west/peak", depth: 2, rootOrgId: acme.id, isWhiteLabel: true });
  });

  it("gives a second agency a different root", async () => {
    const acme = await createOrg({ type: "AGENCY", name: "Acme", slug: "acme" });
    const globex = await createOrg({ type: "AGENCY", name: "Globex", slug: "globex" });

    expect(globex.rootOrgId).not.toBe(acme.rootOrgId);
  });

  it("throws when the parent does not exist", async () => {
    await expect(
      createOrg({ type: "BRANCH", name: "Orphan", slug: "orphan", parentId: "00000000-0000-0000-0000-000000000000" }),
    ).rejects.toThrow("Parent organization not found");
  });
});

describe("resolvePrimaryHost", () => {
  it("falls back to the slug subdomain", async () => {
    const acme = await createOrg({ type: "AGENCY", name: "Acme", slug: "acme" });

    await expect(resolvePrimaryHost(acme)).resolves.toBe(`acme.${env.APP_APEX}`);
  });

  it("prefers a verified custom domain", async () => {
    const acme = await createOrg({ type: "AGENCY", name: "Acme", slug: "acme" });
    await prisma.domain.create({ data: { orgId: acme.id, hostname: "agency.test", status: "VERIFIED" } });

    await expect(resolvePrimaryHost(acme)).resolves.toBe("agency.test");
  });

  it("ignores a domain that is still pending verification", async () => {
    const acme = await createOrg({ type: "AGENCY", name: "Acme", slug: "acme" });
    await prisma.domain.create({ data: { orgId: acme.id, hostname: "agency.test", status: "PENDING" } });

    await expect(resolvePrimaryHost(acme)).resolves.toBe(`acme.${env.APP_APEX}`);
  });
});

describe("buildOrigin", () => {
  it("joins scheme, host and the configured port", () => {
    const port = env.PUBLIC_PORT ? `:${env.PUBLIC_PORT}` : "";
    expect(buildOrigin("acme.localhost")).toBe(`${env.PUBLIC_SCHEME}://acme.localhost${port}`);
  });

  it("returns a plain string, not a promise", () => {
    expect(typeof buildOrigin("acme.localhost")).toBe("string");
  });
});
