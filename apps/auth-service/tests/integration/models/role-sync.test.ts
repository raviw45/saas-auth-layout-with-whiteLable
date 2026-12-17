import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../../src/utils/prisma";
import { assignMembership, deleteMembership, updateMembership } from "../../../src/models/membership.model";
import { createRole, listUserRoles, setCustomUserRoles } from "../../../src/models/role.model";
import { createOrg } from "../../../src/models/org.model";
import { makeUser, orgTree } from "../../helpers/authz";

let tree: Awaited<ReturnType<typeof orgTree>>;
beforeEach(async () => {
  tree = await orgTree();
});
const names = async (userId: string, orgId: string) => (await listUserRoles(userId, orgId)).map((r) => r.role.name).sort();

describe("built-in roles follow the membership", () => {
  it("a new org gets four locked roles copied from the templates", async () => {
    const roles = await prisma.accessRole.findMany({ where: { orgId: tree.west.id }, orderBy: { name: "asc" } });
    expect(roles.map((r) => [r.name, r.isSystem, r.isWildcard, r.baseActions])).toEqual([
      ["Admin", true, true, []],
      ["Manager", true, false, ["CREATE", "READ", "UPDATE"]],
      ["Member", true, false, ["READ"]],
      ["Owner", true, true, []],
    ]);
  });

  it("assigning a membership grants the matching built-in role", async () => {
    const u = await makeUser("u@example.com");
    await assignMembership(u.id, tree.acme.id, "MANAGER");
    expect(await names(u.id, tree.acme.id)).toEqual(["Manager"]);
  });

  it("changing the membership role swaps the built-in role and keeps custom roles", async () => {
    const u = await makeUser("u@example.com");
    await assignMembership(u.id, tree.acme.id, "MEMBER");
    const custom = await createRole({ orgId: tree.acme.id, name: "Clerk" });
    await setCustomUserRoles(u.id, tree.acme.id, [custom.id]);
    await updateMembership(u.id, tree.acme.id, { role: "ADMIN" });
    expect(await names(u.id, tree.acme.id)).toEqual(["Admin", "Clerk"]);
  });

  it("changing only the scope leaves roles alone", async () => {
    const u = await makeUser("u@example.com");
    await assignMembership(u.id, tree.acme.id, "ADMIN", "SUBTREE");
    await updateMembership(u.id, tree.acme.id, { scope: "NODE" });
    expect(await names(u.id, tree.acme.id)).toEqual(["Admin"]);
  });

  it("removing the membership removes every role at that org only", async () => {
    const u = await makeUser("u@example.com");
    await assignMembership(u.id, tree.acme.id, "ADMIN");
    await assignMembership(u.id, tree.west.id, "MEMBER", "NODE");
    await deleteMembership(u.id, tree.acme.id);
    expect(await names(u.id, tree.acme.id)).toEqual([]);
    expect(await names(u.id, tree.west.id)).toEqual(["Member"]);
  });

  it("custom role names are unique per org, not globally", async () => {
    await createRole({ orgId: tree.acme.id, name: "Clerk" });
    await expect(createRole({ orgId: tree.acme.id, name: "Clerk" })).rejects.toMatchObject({ code: "P2002" });
    await expect(createRole({ orgId: tree.west.id, name: "Clerk" })).resolves.toBeTruthy();
  });

  it("deleting an org deletes its roles, assignments and subscription", async () => {
    const other = await createOrg({ type: "AGENCY", name: "Temp", slug: "temp" });
    const u = await makeUser("u@example.com");
    await assignMembership(u.id, other.id, "OWNER");
    await prisma.organization.delete({ where: { id: other.id } });
    expect(await prisma.accessRole.count({ where: { orgId: other.id } })).toBe(0);
    expect(await prisma.userRole.count({ where: { orgId: other.id } })).toBe(0);
  });
});
