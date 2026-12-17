import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../../src/utils/prisma";
import { del, get, patch, post, put } from "../../helpers/http";
import { signIn } from "../../helpers/session";
import { makeMember, makeSuperAdmin, orgTree, PASSWORD, sellHotel } from "../../helpers/authz";

let tree: Awaited<ReturnType<typeof orgTree>>;
let root: { cookie: string; host: string };
beforeEach(async () => {
  tree = await orgTree();
  await makeSuperAdmin("root@example.com", tree.acme.id);
  await makeMember("owner@example.com", tree.acme.id, "OWNER");
  root = await signIn({ email: "root@example.com", password: PASSWORD });
});

const R = () => ({ Cookie: root.cookie });
const claimsOf = async (email: string) => {
  const s = await signIn({ email, password: PASSWORD });
  return (await get("/auth/claims", s.host).set("Cookie", s.cookie).expect(200)).body.response;
};
const modules = async () => (await get("/platform/modules", root.host).set(R()).expect(200)).body.response as { id: string; key: string; resources: { key: string }[] }[];

describe("modules", () => {
  it("updates name and description, rejects an empty or unknown change", async () => {
    const mod = (await post("/platform/modules", root.host).set(R()).send({ key: "hotel", name: "Hotel" }).expect(201)).body.response;
    const res = await patch(`/platform/modules/${mod.id}`, root.host).set(R()).send({ name: "Hotels", description: "Rooms" }).expect(200);
    expect(res.body.response).toMatchObject({ name: "Hotels", description: "Rooms", isActive: true });
    await patch(`/platform/modules/${mod.id}`, root.host).set(R()).send({}).expect(400);
    await patch(`/platform/modules/${crypto.randomUUID()}`, root.host).set(R()).send({ name: "x" }).expect(404);
  });

  it("deactivating a module removes it, and its permissions, from every org at once", async () => {
    const { mod } = await sellHotel(tree.acme.id);
    expect((await claimsOf("owner@example.com")).permissions).toContain("hotel.booking.read");
    await patch(`/platform/modules/${mod.id}`, root.host).set(R()).send({ isActive: false }).expect(200);
    const after = await claimsOf("owner@example.com");
    expect(after.modules).toEqual(["billing", "platform"]);
    expect(after.permissions.some((p: string) => p.startsWith("hotel."))).toBe(false);
  });

  it("resources: duplicate key 409, unknown module 404, key format enforced", async () => {
    const mod = (await post("/platform/modules", root.host).set(R()).send({ key: "hotel", name: "Hotel" }).expect(201)).body.response;
    await post(`/platform/modules/${mod.id}/resources`, root.host).set(R()).send({ key: "booking", name: "B" }).expect(201);
    await post(`/platform/modules/${mod.id}/resources`, root.host).set(R()).send({ key: "booking", name: "B2" }).expect(409);
    await post(`/platform/modules/${crypto.randomUUID()}/resources`, root.host).set(R()).send({ key: "x1", name: "X" }).expect(404);
    await post(`/platform/modules/${mod.id}/resources`, root.host).set(R()).send({ key: "Bad-Key", name: "X" }).expect(400);
    expect((await modules()).find((m) => m.key === "hotel")!.resources.map((r) => r.key)).toEqual(["booking"]);
  });

  it("a new resource is covered by wildcard roles immediately", async () => {
    const { mod } = await sellHotel(tree.acme.id);
    expect((await claimsOf("owner@example.com")).permissions).not.toContain("hotel.guest.read");
    await post(`/platform/modules/${mod.id}/resources`, root.host).set(R()).send({ key: "guest", name: "Guests" }).expect(201);
    expect((await claimsOf("owner@example.com")).permissions).toContain("hotel.guest.read");
  });
});

describe("plans", () => {
  it("creates with defaults, rejects duplicates and bad values", async () => {
    const res = await post("/platform/plans", root.host).set(R()).send({ key: "pro", name: "Pro" }).expect(201);
    expect(res.body.response).toMatchObject({ priceMinor: 0, currency: "INR", interval: "MONTH", isPublic: true, isActive: true });
    await post("/platform/plans", root.host).set(R()).send({ key: "pro", name: "Again" }).expect(409);
    await post("/platform/plans", root.host).set(R()).send({ key: "neg", name: "N", priceMinor: -1 }).expect(400);
    await post("/platform/plans", root.host).set(R()).send({ key: "badint", name: "N", interval: "WEEK" }).expect(400);
    await post("/platform/plans", root.host).set(R()).send({ key: "cur", name: "N", currency: "RUPEES" }).expect(400);
  });

  it("updates price and visibility; unknown plan is 404; empty body 400", async () => {
    const plan = (await post("/platform/plans", root.host).set(R()).send({ key: "pro", name: "Pro" }).expect(201)).body.response;
    const res = await patch(`/platform/plans/${plan.id}`, root.host).set(R()).send({ priceMinor: 500, isPublic: false }).expect(200);
    expect(res.body.response).toMatchObject({ priceMinor: 500, isPublic: false });
    await patch(`/platform/plans/${plan.id}`, root.host).set(R()).send({}).expect(400);
    await patch(`/platform/plans/${crypto.randomUUID()}`, root.host).set(R()).send({ name: "x" }).expect(404);
  });

  it("replacing a plan's modules takes effect for subscribed orgs; unknowns are refused", async () => {
    const { mod, plan } = await sellHotel(tree.acme.id);
    expect((await claimsOf("owner@example.com")).modules).toContain("hotel");
    await put(`/platform/plans/${plan.id}/modules`, root.host).set(R()).send({ modules: [] }).expect(204);
    expect((await claimsOf("owner@example.com")).modules).not.toContain("hotel");
    await put(`/platform/plans/${plan.id}/modules`, root.host).set(R()).send({ modules: [{ moduleId: mod.id, limits: { bookingsPerMonth: 5 } }] }).expect(204);
    expect((await claimsOf("owner@example.com")).modules).toContain("hotel");
    await put(`/platform/plans/${plan.id}/modules`, root.host).set(R()).send({ modules: [{ moduleId: crypto.randomUUID() }] }).expect(400);
    await put(`/platform/plans/${crypto.randomUUID()}/modules`, root.host).set(R()).send({ modules: [] }).expect(404);
  });

  it("listing shows each plan's module keys", async () => {
    await sellHotel(tree.acme.id);
    const res = await get("/platform/plans", root.host).set(R()).expect(200);
    expect(res.body.response[0].modules.map((m: { module: { key: string } }) => m.module.key)).toEqual(["hotel"]);
  });
});

describe("subscriptions and module grants", () => {
  it("TRIALING and PAST_DUE keep the modules, CANCELED removes them", async () => {
    const { plan } = await sellHotel(tree.acme.id);
    for (const [status, has] of [["TRIALING", true], ["PAST_DUE", true], ["CANCELED", false], ["ACTIVE", true]] as const) {
      await put(`/platform/orgs/${tree.acme.id}/subscription`, root.host).set(R()).send({ planId: plan.id, status }).expect(200);
      expect((await claimsOf("owner@example.com")).modules.includes("hotel"), status).toBe(has);
    }
  });

  it("unknown plan or org is 404; a bad payer is 400", async () => {
    const { plan } = await sellHotel(tree.acme.id);
    await put(`/platform/orgs/${tree.acme.id}/subscription`, root.host).set(R()).send({ planId: crypto.randomUUID() }).expect(404);
    await put(`/platform/orgs/${crypto.randomUUID()}/subscription`, root.host).set(R()).send({ planId: plan.id }).expect(404);
    await put(`/platform/orgs/${tree.acme.id}/subscription`, root.host).set(R()).send({ planId: plan.id, billedToOrgId: crypto.randomUUID() }).expect(404);
  });

  it("a child's own subscription overrides the inherited one", async () => {
    const { plan } = await sellHotel(tree.acme.id);
    const other = (await post("/platform/plans", root.host).set(R()).send({ key: "basic", name: "Basic" }).expect(201)).body.response;
    await put(`/platform/orgs/${tree.nova.id}/subscription`, root.host).set(R()).send({ planId: other.id }).expect(200);
    await makeMember("nova@example.com", tree.nova.id, "OWNER", "NODE");
    expect((await claimsOf("nova@example.com")).modules).toEqual(["billing", "platform"]); // basic has no modules; acme's hotel is not inherited
    expect((await claimsOf("owner@example.com")).modules).toContain("hotel");
    void plan;
  });

  it("grants: unknown org/module 404; switching on adds a module the plan lacks", async () => {
    const mod = (await post("/platform/modules", root.host).set(R()).send({ key: "extra", name: "Extra" }).expect(201)).body.response;
    await put(`/platform/orgs/${crypto.randomUUID()}/modules/${mod.id}`, root.host).set(R()).send({ enabled: true }).expect(404);
    await put(`/platform/orgs/${tree.acme.id}/modules/${crypto.randomUUID()}`, root.host).set(R()).send({ enabled: true }).expect(404);
    await put(`/platform/orgs/${tree.acme.id}/modules/${mod.id}`, root.host).set(R()).send({ enabled: true }).expect(204);
    expect((await claimsOf("owner@example.com")).modules).toContain("extra");
    await put(`/platform/orgs/${tree.acme.id}/modules/${mod.id}`, root.host).set(R()).send({ enabled: "yes" }).expect(400);
    await del(`/platform/orgs/${tree.acme.id}/modules/${mod.id}`, root.host).set(R()).expect(204);
    expect((await claimsOf("owner@example.com")).modules).not.toContain("extra");
  });
});

describe("templates", () => {
  it("creates with permissions, then edits name and permissions", async () => {
    const perms = (await modules()).find((m) => m.key === "platform")!;
    expect(perms).toBeTruthy();
    const { listPermissionKeys } = await import("../../../src/models/catalog.model");
    const read = (await listPermissionKeys()).find((p) => p.key === "platform.role.read")!;
    const tpl = (await post("/platform/templates", root.host).set(R()).send({ key: "auditor", name: "Auditor", permissionIds: [read.id] }).expect(201)).body.response;
    expect(tpl.permissionIds).toEqual([read.id]);
    const upd = await patch(`/platform/templates/${tpl.id}`, root.host).set(R()).send({ name: "Compliance auditor", permissionIds: [] }).expect(200);
    expect(upd.body.response).toMatchObject({ name: "Compliance auditor", permissionIds: [] });
    const list = (await get("/platform/templates", root.host).set(R()).expect(200)).body.response;
    expect(list.map((t: { key: string }) => t.key)).toEqual(["ADMIN", "MANAGER", "MEMBER", "OWNER", "auditor"]);
  });

  it("refuses unknown permissions, unknown modules, unknown templates and empty updates", async () => {
    await post("/platform/templates", root.host).set(R()).send({ key: "bad", name: "B", permissionIds: [crypto.randomUUID()] }).expect(400);
    await post("/platform/templates", root.host).set(R()).send({ key: "bad", name: "B", moduleId: crypto.randomUUID() }).expect(400);
    const tpl = (await post("/platform/templates", root.host).set(R()).send({ key: "ok", name: "Ok" }).expect(201)).body.response;
    await patch(`/platform/templates/${tpl.id}`, root.host).set(R()).send({ permissionIds: [crypto.randomUUID()] }).expect(400);
    await patch(`/platform/templates/${tpl.id}`, root.host).set(R()).send({}).expect(400);
    await patch(`/platform/templates/${crypto.randomUUID()}`, root.host).set(R()).send({ name: "x" }).expect(404);
  });
});

describe("audit trail", () => {
  it("records who did what, with the request's transaction id", async () => {
    const res = await post("/platform/modules", root.host).set(R()).send({ key: "hotel", name: "Hotel" }).expect(201);
    const events = await prisma.auditEvent.findMany({ where: { action: "module.create" } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ targetType: "module", targetId: res.body.response.id });
    expect(events[0]!.actorId).toBeTruthy();
    expect(events[0]!.transactionId).toBe(res.body.context.transactionId);
  });

  it("covers subscription, grant and role changes", async () => {
    const { plan, mod } = await sellHotel(tree.acme.id);
    await put(`/platform/orgs/${tree.acme.id}/subscription`, root.host).set(R()).send({ planId: plan.id }).expect(200);
    await put(`/platform/orgs/${tree.acme.id}/modules/${mod.id}`, root.host).set(R()).send({ enabled: false }).expect(204);
    const actions = (await prisma.auditEvent.findMany({ orderBy: { createdAt: "asc" } })).map((e) => e.action);
    expect(actions).toEqual(["subscription.set", "module.grant.set"]);
  });
});
