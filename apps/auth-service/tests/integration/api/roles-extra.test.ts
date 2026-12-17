import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../../src/utils/prisma";
import { del, get, patch, post, put } from "../../helpers/http";
import { signIn } from "../../helpers/session";
import { makeMember, orgTree, permissionId, PASSWORD, sellHotel } from "../../helpers/authz";

let tree: Awaited<ReturnType<typeof orgTree>>;
let owner: { cookie: string; host: string };
let ids: { member: string; owner: string };
beforeEach(async () => {
  tree = await orgTree();
  await sellHotel(tree.acme.id);
  ids = { owner: (await makeMember("owner@example.com", tree.acme.id, "OWNER")).id, member: (await makeMember("member@example.com", tree.acme.id, "MEMBER")).id };
  owner = await signIn({ email: "owner@example.com", password: PASSWORD });
});
const O = () => ({ Cookie: owner.cookie });
const roles = (orgId = tree.acme.id) => `/orgs/${orgId}/roles`;
const memberRoles = (userId = ids.member, orgId = tree.acme.id) => `/orgs/${orgId}/members/${userId}/roles`;
const makeRole = async (name: string, permissionIds: string[] = [], orgId = tree.acme.id) =>
  (await post(roles(orgId), owner.host).set(O()).send({ name, permissionIds }).expect(201)).body.response;

describe("editing roles", () => {
  it("renames and re-describes a role; keeps permissions when they are not sent", async () => {
    const read = await permissionId("hotel.booking.read");
    const role = await makeRole("Clerk", [read]);
    const res = await patch(`${roles()}/${role.id}`, owner.host).set(O()).send({ name: "Front desk", description: "Desk staff" }).expect(200);
    expect(res.body.response).toMatchObject({ name: "Front desk", description: "Desk staff", permissionIds: [read] });
  });

  it("clears a description with null", async () => {
    const role = (await post(roles(), owner.host).set(O()).send({ name: "A", description: "x" }).expect(201)).body.response;
    const res = await patch(`${roles()}/${role.id}`, owner.host).set(O()).send({ description: null }).expect(200);
    expect(res.body.response.description).toBeNull();
  });

  it("rejects a name that is taken, an empty change, and unknown roles", async () => {
    const a = await makeRole("A");
    await makeRole("B");
    await patch(`${roles()}/${a.id}`, owner.host).set(O()).send({ name: "B" }).expect(409);
    await patch(`${roles()}/${a.id}`, owner.host).set(O()).send({}).expect(400);
    await patch(`${roles()}/${crypto.randomUUID()}`, owner.host).set(O()).send({ name: "Z" }).expect(404);
    await del(`${roles()}/${crypto.randomUUID()}`, owner.host).set(O()).expect(404);
  });

  it("a role cannot be edited or deleted through a different org's URL", async () => {
    const role = await makeRole("Clerk");
    await patch(`${roles(tree.west.id)}/${role.id}`, owner.host).set(O()).send({ name: "Hijack" }).expect(404);
    await del(`${roles(tree.west.id)}/${role.id}`, owner.host).set(O()).expect(404);
  });
});

describe("roles inside the org tree", () => {
  it("an owner can manage roles of a descendant org, and they apply there", async () => {
    const role = await makeRole("West clerk", [await permissionId("hotel.booking.read")], tree.west.id);
    const westUser = await makeMember("w@example.com", tree.west.id, "MEMBER", "NODE");
    await put(memberRoles(westUser.id, tree.west.id), owner.host).set(O()).send({ roleIds: [role.id] }).expect(200);
    const s = await signIn({ email: "w@example.com", password: PASSWORD });
    const claims = (await get("/auth/claims", s.host).set("Cookie", s.cookie).expect(200)).body.response;
    expect(claims.org).toBe(tree.west.id);
    expect(claims.permissions).toContain("hotel.booking.read"); // west inherits acme's plan
  });

  it("an org outside the actor's reach answers 404", async () => {
    const { createOrg } = await import("../../../src/models/org.model");
    const globex = await createOrg({ type: "AGENCY", name: "Globex", slug: "globex" });
    await get(roles(globex.id), owner.host).set(O()).expect(404);
    await post(roles(globex.id), owner.host).set(O()).send({ name: "x" }).expect(404);
  });
});

describe("copying templates", () => {
  it("copying the wildcard Owner template yields an explicit list limited to the org's modules", async () => {
    const { listTemplates } = await import("../../../src/models/template.model");
    const tpl = (await listTemplates()).find((t) => t.key === "OWNER")!;
    const res = await post(roles(), owner.host).set(O()).send({ name: "Clone", fromTemplateId: tpl.id }).expect(201);
    const { listPermissionKeys } = await import("../../../src/models/catalog.model");
    const all = await listPermissionKeys();
    expect(res.body.response.permissionIds).toHaveLength(all.length); // platform + billing + hotel, all five actions each
    expect(res.body.response.isWildcard).toBe(false);
  });

  it("an unknown template is 404", async () => {
    await post(roles(), owner.host).set(O()).send({ name: "x", fromTemplateId: crypto.randomUUID() }).expect(404);
  });
});

describe("member roles", () => {
  it("lists, replaces and clears a member's custom roles; duplicates collapse", async () => {
    const a = await makeRole("A");
    const b = await makeRole("B");
    expect((await get(memberRoles(), owner.host).set(O()).expect(200)).body.response.map((r: { name: string }) => r.name)).toEqual(["Member"]);

    const set = await put(memberRoles(), owner.host).set(O()).send({ roleIds: [a.id, a.id, b.id] }).expect(200);
    expect(set.body.response.map((r: { name: string }) => r.name).sort()).toEqual(["A", "B", "Member"]); // built-in role is kept
    const swap = await put(memberRoles(), owner.host).set(O()).send({ roleIds: [b.id] }).expect(200);
    expect(swap.body.response.map((r: { name: string }) => r.name).sort()).toEqual(["B", "Member"]);
    const clear = await put(memberRoles(), owner.host).set(O()).send({ roleIds: [] }).expect(200);
    expect(clear.body.response.map((r: { name: string }) => r.name)).toEqual(["Member"]);
  });

  it("refuses non-members, unknown roles, malformed bodies", async () => {
    const stranger = await prisma.user.create({ data: { email: "s@example.com", name: "S", passwordHash: "x" } });
    await get(memberRoles(stranger.id), owner.host).set(O()).expect(404);
    await put(memberRoles(stranger.id), owner.host).set(O()).send({ roleIds: [] }).expect(404);
    await put(memberRoles(), owner.host).set(O()).send({ roleIds: [crypto.randomUUID()] }).expect(400);
    await put(memberRoles(), owner.host).set(O()).send({ roleIds: "nope" }).expect(400);
    await put(memberRoles(), owner.host).set(O()).send({}).expect(400);
  });

  it("removing the membership removes the member's roles", async () => {
    const a = await makeRole("A");
    await put(memberRoles(), owner.host).set(O()).send({ roleIds: [a.id] }).expect(200);
    await del(`/orgs/${tree.acme.id}/members/${ids.member}`, owner.host).set(O()).expect(204);
    expect(await prisma.userRole.count({ where: { userId: ids.member } })).toBe(0);
  });

  it("deleting a role removes it from its holders", async () => {
    const a = await makeRole("A");
    await put(memberRoles(), owner.host).set(O()).send({ roleIds: [a.id] }).expect(200);
    await del(`${roles()}/${a.id}`, owner.host).set(O()).expect(204);
    expect(await prisma.userRole.count({ where: { roleId: a.id } })).toBe(0);
  });
});

describe("audit", () => {
  it("role changes are recorded against the org", async () => {
    const role = await makeRole("A");
    await patch(`${roles()}/${role.id}`, owner.host).set(O()).send({ name: "A2" }).expect(200);
    await del(`${roles()}/${role.id}`, owner.host).set(O()).expect(204);
    const events = await prisma.auditEvent.findMany({ where: { orgId: tree.acme.id }, orderBy: { createdAt: "asc" } });
    expect(events.map((e) => e.action)).toEqual(["role.create", "role.update", "role.delete"]);
    expect(events.every((e) => e.actorId === ids.owner)).toBe(true);
  });
});
