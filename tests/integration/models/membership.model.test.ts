import { beforeEach, describe, it, expect } from "vitest";
import { createUser } from "../../../src/models/user.model";
import { assignMembership, findMembershipsWithPath } from "../../../src/models/membership.model";
import { createOrg } from "../../../src/models/org.model";

let acme: Awaited<ReturnType<typeof createOrg>>;
let west: Awaited<ReturnType<typeof createOrg>>;
let globex: Awaited<ReturnType<typeof createOrg>>;
let userId: string;

beforeEach(async () => {
  acme = await createOrg({ type: "AGENCY", name: "Acme", slug: "acme" });
  west = await createOrg({ type: "BRANCH", name: "West", slug: "acme-west", parentId: acme.id });
  globex = await createOrg({ type: "AGENCY", name: "Globex", slug: "globex" });
  userId = (await createUser("u@example.com", "hash", "U")).id;
});

describe("assignMembership: one agency per user", () => {
  it("allows several memberships inside the same agency tree", async () => {
    await assignMembership(userId, acme.id, "ADMIN", "SUBTREE");
    await expect(assignMembership(userId, west.id, "MANAGER", "NODE")).resolves.toBeDefined();
  });

  it("rejects a membership in a different agency tree with 409", async () => {
    await assignMembership(userId, acme.id, "ADMIN", "SUBTREE");

    await expect(assignMembership(userId, globex.id, "MEMBER", "NODE")).rejects.toMatchObject({ statusCode: 409 });
  });

  it("rejects an unknown organization with 404", async () => {
    await expect(
      assignMembership(userId, "00000000-0000-0000-0000-000000000000", "MEMBER"),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("rejects the same user and org twice (unique constraint)", async () => {
    await assignMembership(userId, acme.id, "ADMIN");
    await expect(assignMembership(userId, acme.id, "MEMBER")).rejects.toThrow();
  });
});

describe("findMembershipsWithPath", () => {
  it("returns an empty list for a user with no memberships", async () => {
    await expect(findMembershipsWithPath(userId)).resolves.toEqual([]);
  });

  it("returns org path and depth alongside role and scope", async () => {
    await assignMembership(userId, acme.id, "ADMIN", "SUBTREE");
    await assignMembership(userId, west.id, "MANAGER", "NODE");

    const grants = await findMembershipsWithPath(userId);

    expect(grants).toHaveLength(2);
    expect(grants).toContainEqual({ orgId: acme.id, orgPath: "/acme", depth: 0, role: "ADMIN", scope: "SUBTREE" });
    expect(grants).toContainEqual({ orgId: west.id, orgPath: "/acme/acme-west", depth: 1, role: "MANAGER", scope: "NODE" });
  });
});
