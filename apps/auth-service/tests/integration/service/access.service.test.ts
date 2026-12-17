import { beforeEach, describe, expect, it } from "vitest";
import { findDefaultOrg, findReachableOrg, listReachableOrgs } from "../../../src/service/access.service";
import { orgTree, makeMember, makeUser } from "../../helpers/authz";

let tree: Awaited<ReturnType<typeof orgTree>>;
beforeEach(async () => {
  tree = await orgTree();
});

describe("listReachableOrgs", () => {
  it("is empty for a user with no membership", async () => {
    const u = await makeUser("none@example.com");
    expect(await listReachableOrgs(u.id)).toEqual([]);
  });

  it("a SUBTREE admin reaches the whole tree, parents first, each with the effective role", async () => {
    const u = await makeMember("a@example.com", tree.acme.id, "ADMIN", "SUBTREE");
    const orgs = await listReachableOrgs(u.id);
    expect(orgs.map((o) => [o.slug, o.role])).toEqual([["acme", "ADMIN"], ["acme-west", "ADMIN"], ["nova", "ADMIN"]]);
  });

  it("a NODE member reaches only that node", async () => {
    const u = await makeMember("n@example.com", tree.west.id, "MANAGER", "NODE");
    expect((await listReachableOrgs(u.id)).map((o) => o.slug)).toEqual(["acme-west"]);
  });

  it("never lists another agency's orgs", async () => {
    const { createOrg } = await import("../../../src/models/org.model");
    await createOrg({ type: "AGENCY", name: "Globex", slug: "globex" });
    const u = await makeMember("a@example.com", tree.acme.id, "ADMIN");
    expect((await listReachableOrgs(u.id)).map((o) => o.slug)).not.toContain("globex");
  });
});

describe("findReachableOrg", () => {
  it("returns an org inside the user's reach", async () => {
    const u = await makeMember("a@example.com", tree.acme.id, "ADMIN");
    expect((await findReachableOrg(u.id, tree.nova.id)).slug).toBe("nova");
  });

  it("answers 404 for both 'does not exist' and 'not yours'", async () => {
    const u = await makeMember("n@example.com", tree.west.id, "MEMBER", "NODE");
    await expect(findReachableOrg(u.id, tree.nova.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(findReachableOrg(u.id, crypto.randomUUID())).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("findDefaultOrg", () => {
  it("prefers a SUBTREE grant over a NODE grant, then the shallowest", async () => {
    const u = await makeMember("n@example.com", tree.west.id, "MANAGER", "NODE");
    expect((await findDefaultOrg(u.id)).slug).toBe("acme-west");
    const v = await makeMember("s@example.com", tree.acme.id, "ADMIN", "SUBTREE");
    expect((await findDefaultOrg(v.id)).slug).toBe("acme");
  });

  it("refuses a user with no membership (403)", async () => {
    const u = await makeUser("none@example.com");
    await expect(findDefaultOrg(u.id)).rejects.toMatchObject({ statusCode: 403 });
  });
});
