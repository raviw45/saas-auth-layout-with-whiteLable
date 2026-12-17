import { beforeEach, describe, expect, it } from "vitest";
import { del, get, patch, post, put } from "../../helpers/http";
import { signIn } from "../../helpers/session";
import { makeMember, orgTree, permissionId, PASSWORD, sellHotel } from "../../helpers/authz";

let tree: Awaited<ReturnType<typeof orgTree>>;
let ids: { owner: string; manager: string; member: string };
beforeEach(async () => {
  tree = await orgTree();
  await sellHotel(tree.acme.id);
  ids = {
    owner: (await makeMember("owner@example.com", tree.acme.id, "OWNER")).id,
    manager: (await makeMember("manager@example.com", tree.acme.id, "MANAGER")).id,
    member: (await makeMember("member@example.com", tree.acme.id, "MEMBER")).id,
  };
});

const as = (email: string) => signIn({ email, password: PASSWORD });
const roles = (orgId = tree.acme.id) => `/orgs/${orgId}/roles`;

describe("built-in roles", () => {
  it("every org starts with Owner, Admin, Manager and Member, locked", async () => {
    const { cookie, host } = await as("owner@example.com");
    const res = await get(roles(), host).set("Cookie", cookie).expect(200);
    expect(res.body.response.map((r: { name: string; isSystem: boolean }) => [r.name, r.isSystem])).toEqual([
      ["Admin", true], ["Manager", true], ["Member", true], ["Owner", true],
    ]);
    const owner = res.body.response.find((r: { name: string }) => r.name === "Owner");
    await patch(`${roles()}/${owner.id}`, host).set("Cookie", cookie).send({ name: "Boss" }).expect(409);
    await del(`${roles()}/${owner.id}`, host).set("Cookie", cookie).expect(409);
  });

  it("a Member cannot even list roles; a Manager can list but not create", async () => {
    // two gates: the permission key (platform.role.*) and the membership level in the org tree
    const m = await as("member@example.com");
    await get(roles(), m.host).set("Cookie", m.cookie).expect(403);
    const mg = await as("manager@example.com");
    await get(roles(), mg.host).set("Cookie", mg.cookie).expect(200);
    await post(roles(), mg.host).set("Cookie", mg.cookie).send({ name: "x" }).expect(403);
  });
});

describe("custom roles", () => {
  it("creates a module role, assigns it, and the holder's claims change immediately", async () => {
    const owner = await as("owner@example.com");
    const member = await as("member@example.com");
    const read = await permissionId("hotel.booking.read");
    const manage = await permissionId("hotel.booking.manage");

    const role = await post(roles(), owner.host).set("Cookie", owner.cookie).send({ name: "Hotel clerk", permissionIds: [read] }).expect(201);
    await put(`/orgs/${tree.acme.id}/members/${ids.member}/roles`, owner.host).set("Cookie", owner.cookie).send({ roleIds: [role.body.response.id] }).expect(200);

    let claims = await get("/auth/claims", member.host).set("Cookie", member.cookie).expect(200);
    expect(claims.body.response.permissions).toContain("hotel.booking.read");
    expect(claims.body.response.permissions).not.toContain("hotel.booking.create");

    // upgrade the role to MANAGE: the member can now do all four
    await patch(`${roles()}/${role.body.response.id}`, owner.host).set("Cookie", owner.cookie).send({ permissionIds: [manage] }).expect(200);
    claims = await get("/auth/claims", member.host).set("Cookie", member.cookie).expect(200);
    expect(claims.body.response.permissions).toEqual(expect.arrayContaining(["hotel.booking.create", "hotel.booking.delete"]));

    // delete it: the access disappears
    await del(`${roles()}/${role.body.response.id}`, owner.host).set("Cookie", owner.cookie).expect(204);
    claims = await get("/auth/claims", member.host).set("Cookie", member.cookie).expect(200);
    expect(claims.body.response.permissions).not.toContain("hotel.booking.create");
  });

  it("copies a platform template", async () => {
    const owner = await as("owner@example.com");
    const { listTemplates } = await import("../../../src/models/template.model");
    const manager = (await listTemplates()).find((t) => t.key === "MANAGER")!;
    const res = await post(roles(), owner.host).set("Cookie", owner.cookie).send({ name: "Copy of manager", fromTemplateId: manager.id }).expect(201);
    expect(res.body.response.permissionIds.length).toBeGreaterThan(0);
    expect(res.body.response.isSystem).toBe(false);
  });

  it("refuses a duplicate name, an unknown permission, and a module the org does not have", async () => {
    const owner = await as("owner@example.com");
    const read = await permissionId("hotel.booking.read");
    await post(roles(), owner.host).set("Cookie", owner.cookie).send({ name: "Owner" }).expect(409);
    await post(roles(), owner.host).set("Cookie", owner.cookie).send({ name: "Ghost", permissionIds: [crypto.randomUUID()] }).expect(400);
    // Globex-like org without the module: build one outside the sold tree
    const { createOrg } = await import("../../../src/models/org.model");
    const other = await createOrg({ type: "AGENCY", name: "Other", slug: "other" });
    const o = await makeMember("other@example.com", other.id, "OWNER");
    expect(o.id).toBeTruthy();
    const otherOwner = await as("other@example.com");
    await post(roles(other.id), otherOwner.host).set("Cookie", otherOwner.cookie).send({ name: "Hotel", permissionIds: [read] }).expect(400);
  });

  it("cannot grant permissions the actor lacks (no privilege escalation)", async () => {
    // An admin whose ONLY rights are role management plus read on hotel bookings
    const admin = await makeMember("admin@example.com", tree.west.id, "ADMIN", "NODE");
    const { createRole, setCustomUserRoles } = await import("../../../src/models/role.model");
    const { prisma } = await import("../../../src/utils/prisma");
    await prisma.userRole.deleteMany({ where: { userId: admin.id } }); // drop the wildcard built-in role
    const limited = await createRole({
      orgId: tree.west.id,
      name: "Limited",
      permissionIds: [await permissionId("platform.role.manage"), await permissionId("hotel.booking.read")],
    });
    await setCustomUserRoles(admin.id, tree.west.id, [limited.id]);

    const a = await as("admin@example.com");
    const ok = await post(roles(tree.west.id), a.host).set("Cookie", a.cookie).send({ name: "Fine", permissionIds: [await permissionId("hotel.booking.read")] });
    expect(ok.status).toBe(201);
    const bad = await post(roles(tree.west.id), a.host).set("Cookie", a.cookie).send({ name: "Sneaky", permissionIds: [await permissionId("hotel.booking.create")] });
    expect(bad.status).toBe(403);
    expect(bad.body.context.message).toMatch(/do not have yourself/);
  });

  it("cannot change your own roles, built-in roles via this API, or roles of another org", async () => {
    const owner = await as("owner@example.com");
    const role = await post(roles(), owner.host).set("Cookie", owner.cookie).send({ name: "Clerk" }).expect(201);
    await put(`/orgs/${tree.acme.id}/members/${ids.owner}/roles`, owner.host).set("Cookie", owner.cookie).send({ roleIds: [role.body.response.id] }).expect(400);

    const all = await get(roles(), owner.host).set("Cookie", owner.cookie);
    const builtin = all.body.response.find((r: { name: string }) => r.name === "Admin");
    await put(`/orgs/${tree.acme.id}/members/${ids.member}/roles`, owner.host).set("Cookie", owner.cookie).send({ roleIds: [builtin.id] }).expect(400);

    const westRole = await post(roles(tree.west.id), owner.host).set("Cookie", owner.cookie).send({ name: "West only" }).expect(201);
    await put(`/orgs/${tree.acme.id}/members/${ids.member}/roles`, owner.host).set("Cookie", owner.cookie).send({ roleIds: [westRole.body.response.id] }).expect(400);
  });

  it("changing a member's membership role swaps their built-in role", async () => {
    const owner = await as("owner@example.com");
    await patch(`/orgs/${tree.acme.id}/members/${ids.member}`, owner.host).set("Cookie", owner.cookie).send({ role: "ADMIN" }).expect(200);
    const again = await as("member@example.com"); // session was revoked by the change
    const claims = await get("/auth/claims", again.host).set("Cookie", again.cookie).expect(200);
    expect(claims.body.response.permissions).toContain("platform.role.create");
  });
});
