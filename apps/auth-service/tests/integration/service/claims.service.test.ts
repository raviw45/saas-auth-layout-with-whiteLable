import { beforeEach, describe, expect, it } from "vitest";
import { getClaims } from "../../../src/service/claims.service";
import { bumpAuthzVersion } from "../../../src/service/authz-version.service";
import { createRole } from "../../../src/models/role.model";
import { setCustomUserRoles } from "../../../src/models/role.model";
import { setModuleGrant, upsertSubscription } from "../../../src/models/plan.model";
import { orgTree, makeMember, permissionId, sellHotel } from "../../helpers/authz";
import type { Organization } from "../../../src/types/org";

let tree: Awaited<ReturnType<typeof orgTree>>;
beforeEach(async () => {
  tree = await orgTree();
});

const claimsOf = async (userId: string, org: Organization) => (await getClaims(userId, org))!;

describe("claims", () => {
  it("returns null when no membership reaches the org", async () => {
    const outsider = await makeMember("o@example.com", tree.west.id, "MEMBER", "NODE");
    expect(await getClaims(outsider.id, tree.nova)).toBeNull();
  });

  it("built-in roles on the core modules: Member reads, Manager has no delete or manage, Owner has everything", async () => {
    const m = await makeMember("m@example.com", tree.acme.id, "MEMBER");
    const g = await makeMember("g@example.com", tree.acme.id, "MANAGER");
    const o = await makeMember("o@example.com", tree.acme.id, "OWNER");
    expect((await claimsOf(m.id, tree.acme)).permissions).toEqual(["billing.payment.read", "billing.subscription.read", "platform.role.read"]);
    expect((await claimsOf(g.id, tree.acme)).permissions).toEqual([
      "billing.payment.create", "billing.payment.read", "billing.payment.update",
      "billing.subscription.create", "billing.subscription.read", "billing.subscription.update",
      "platform.role.create", "platform.role.read", "platform.role.update",
    ]);
    const owner = (await claimsOf(o.id, tree.acme)).permissions;
    expect(owner).toHaveLength(15);
    expect(owner).toContain("billing.subscription.manage"); // only wildcard roles can pay for plans
  });

  it("Manager and Member built-in roles cover a module sold later, with no per-module setup", async () => {
    const mgr = await makeMember("mg@example.com", tree.acme.id, "MANAGER");
    const mem = await makeMember("mem@example.com", tree.acme.id, "MEMBER");
    await sellHotel(tree.acme.id);
    await bumpAuthzVersion(tree.acme.rootOrgId);
    const m = (await claimsOf(mgr.id, tree.acme)).permissions.filter((p) => p.startsWith("hotel."));
    expect(m).toEqual(["hotel.booking.create", "hotel.booking.read", "hotel.booking.update"]);
    expect((await claimsOf(mem.id, tree.acme)).permissions.filter((p) => p.startsWith("hotel."))).toEqual(["hotel.booking.read"]);
  });

  it("modules come from the subscription, and wildcard roles pick up the new module's permissions", async () => {
    const owner = await makeMember("o@example.com", tree.acme.id, "OWNER");
    expect((await claimsOf(owner.id, tree.acme)).modules).toEqual(["billing", "platform"]);

    await sellHotel(tree.acme.id);
    await bumpAuthzVersion(tree.acme.rootOrgId);
    const claims = await claimsOf(owner.id, tree.acme);
    expect(claims.modules).toEqual(["billing", "hotel", "platform"]);
    expect(claims.permissions).toContain("hotel.booking.delete");
  });

  it("a child org inherits the nearest ancestor's plan", async () => {
    const owner = await makeMember("o@example.com", tree.acme.id, "OWNER");
    await sellHotel(tree.acme.id);
    expect((await claimsOf(owner.id, tree.nova)).modules).toEqual(["billing", "hotel", "platform"]);
  });

  it("a canceled subscription removes its modules", async () => {
    const owner = await makeMember("o@example.com", tree.acme.id, "OWNER");
    const { plan } = await sellHotel(tree.acme.id);
    await upsertSubscription(tree.acme.id, { planId: plan.id, status: "CANCELED" });
    await bumpAuthzVersion(tree.acme.rootOrgId);
    expect((await claimsOf(owner.id, tree.acme)).modules).toEqual(["billing", "platform"]);
  });

  it("a superadmin switch-off beats the plan and cascades to the subtree; a switch-on adds a module", async () => {
    const owner = await makeMember("o@example.com", tree.acme.id, "OWNER");
    const { mod } = await sellHotel(tree.acme.id);
    await setModuleGrant(tree.acme.id, mod.id, false);
    await bumpAuthzVersion(tree.acme.rootOrgId);
    expect((await claimsOf(owner.id, tree.acme)).modules).toEqual(["billing", "platform"]);
    expect((await claimsOf(owner.id, tree.nova)).modules).toEqual(["billing", "platform"]);

    await setModuleGrant(tree.acme.id, mod.id, true);
    await bumpAuthzVersion(tree.acme.rootOrgId);
    expect((await claimsOf(owner.id, tree.acme)).modules).toEqual(["billing", "hotel", "platform"]);
  });

  it("MANAGE on a resource grants all four actions, and only inside enabled modules", async () => {
    const { mod } = await sellHotel(tree.acme.id);
    const user = await makeMember("u@example.com", tree.acme.id, "MEMBER");
    const role = await createRole({ orgId: tree.acme.id, name: "Hotel boss", permissionIds: [await permissionId("hotel.booking.manage")] });
    await setCustomUserRoles(user.id, tree.acme.id, [role.id]);
    await bumpAuthzVersion(tree.acme.rootOrgId);

    const claims = await claimsOf(user.id, tree.acme);
    expect(claims.permissions).toEqual(expect.arrayContaining(["hotel.booking.create", "hotel.booking.read", "hotel.booking.update", "hotel.booking.delete", "hotel.booking.manage"]));

    await setModuleGrant(tree.acme.id, mod.id, false);
    await bumpAuthzVersion(tree.acme.rootOrgId);
    expect((await claimsOf(user.id, tree.acme)).permissions.some((p) => p.startsWith("hotel."))).toBe(false);
  });

  it("a SUBTREE role held at the parent applies at a child; a NODE membership does not reach down", async () => {
    const sub = await makeMember("s@example.com", tree.acme.id, "ADMIN", "SUBTREE");
    const node = await makeMember("n@example.com", tree.acme.id, "ADMIN", "NODE");
    expect((await claimsOf(sub.id, tree.west)).permissions).toContain("platform.role.create");
    expect(await getClaims(node.id, tree.west)).toBeNull();
  });

  it("caches by version: a bump is visible immediately", async () => {
    const owner = await makeMember("o@example.com", tree.acme.id, "OWNER");
    const first = await claimsOf(owner.id, tree.acme);
    await sellHotel(tree.acme.id);
    expect((await claimsOf(owner.id, tree.acme)).modules).toEqual(first.modules); // still cached
    await bumpAuthzVersion(tree.acme.rootOrgId);
    const after = await claimsOf(owner.id, tree.acme);
    expect(after.modules).toEqual(["billing", "hotel", "platform"]);
    expect(after.av).toBeGreaterThan(first.av);
  });
});
