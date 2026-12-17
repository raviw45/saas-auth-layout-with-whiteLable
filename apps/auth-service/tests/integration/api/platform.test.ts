import { beforeEach, describe, expect, it } from "vitest";
import { del, get, patch, post } from "../../helpers/http";
import { put } from "../../helpers/http";
import { signIn } from "../../helpers/session";
import { makeMember, makeSuperAdmin, orgTree, PASSWORD } from "../../helpers/authz";

let tree: Awaited<ReturnType<typeof orgTree>>;
beforeEach(async () => {
  tree = await orgTree();
  await makeSuperAdmin("root@example.com", tree.acme.id);
  await makeMember("owner@example.com", tree.acme.id, "OWNER");
});

const as = (email: string) => signIn({ email, password: PASSWORD });

describe("platform access", () => {
  it("is invisible (404) to anyone who is not a superadmin, even an org owner", async () => {
    const { cookie, host } = await as("owner@example.com");
    await get("/platform/modules", host).set("Cookie", cookie).expect(404);
  });

  it("requires a session", async () => {
    await get("/platform/modules", "acme.localhost").expect(401);
  });
});

describe("catalog", () => {
  it("creates a module and a resource that comes with five permissions", async () => {
    const { cookie, host } = await as("root@example.com");
    const mod = await post("/platform/modules", host).set("Cookie", cookie).send({ key: "hotel", name: "Hotel" }).expect(201);
    const res = await post(`/platform/modules/${mod.body.response.id}/resources`, host).set("Cookie", cookie).send({ key: "booking", name: "Bookings" }).expect(201);
    expect(res.body.response.permissions.map((p: { action: string }) => p.action).sort()).toEqual(["CREATE", "DELETE", "MANAGE", "READ", "UPDATE"]);

    const list = await get("/platform/modules", host).set("Cookie", cookie).expect(200);
    expect(list.body.response.map((m: { key: string }) => m.key)).toEqual(["billing", "hotel", "platform"]);
  });

  it("rejects duplicate keys, bad keys, and deactivating the core module", async () => {
    const { cookie, host } = await as("root@example.com");
    await post("/platform/modules", host).set("Cookie", cookie).send({ key: "hotel", name: "Hotel" }).expect(201);
    await post("/platform/modules", host).set("Cookie", cookie).send({ key: "hotel", name: "Again" }).expect(409);
    await post("/platform/modules", host).set("Cookie", cookie).send({ key: "Bad Key", name: "x" }).expect(400);
    const list = await get("/platform/modules", host).set("Cookie", cookie);
    const core = list.body.response.find((m: { key: string }) => m.key === "platform");
    await patch(`/platform/modules/${core.id}`, host).set("Cookie", cookie).send({ isActive: false }).expect(409);
  });
});

describe("selling modules to an org", () => {
  it("plan + subscription changes what the org's owner can do, immediately", async () => {
    const root = await as("root@example.com");
    const owner = await as("owner@example.com");
    const auth = { Cookie: root.cookie };

    const mod = await post("/platform/modules", root.host).set(auth).send({ key: "hotel", name: "Hotel" }).expect(201);
    await post(`/platform/modules/${mod.body.response.id}/resources`, root.host).set(auth).send({ key: "booking", name: "Bookings" }).expect(201);
    const plan = await post("/platform/plans", root.host).set(auth).send({ key: "pro", name: "Pro", priceMinor: 99900 }).expect(201);
    await put(`/platform/plans/${plan.body.response.id}/modules`, root.host).set(auth).send({ modules: [{ moduleId: mod.body.response.id }] }).expect(204);

    const before = await get("/auth/claims", owner.host).set("Cookie", owner.cookie).expect(200);
    expect(before.body.response.modules).toEqual(["billing", "platform"]);

    await put(`/platform/orgs/${tree.acme.id}/subscription`, root.host).set(auth).send({ planId: plan.body.response.id, provider: "razorpay" }).expect(200);
    const after = await get("/auth/claims", owner.host).set("Cookie", owner.cookie).expect(200);
    expect(after.body.response.modules).toEqual(["billing", "hotel", "platform"]);
    expect(after.body.response.permissions).toContain("hotel.booking.create");

    // kill switch for just this org
    await put(`/platform/orgs/${tree.acme.id}/modules/${mod.body.response.id}`, root.host).set(auth).send({ enabled: false }).expect(204);
    const off = await get("/auth/claims", owner.host).set("Cookie", owner.cookie).expect(200);
    expect(off.body.response.modules).toEqual(["billing", "platform"]);

    await del(`/platform/orgs/${tree.acme.id}/modules/${mod.body.response.id}`, root.host).set(auth).expect(204);
    const back = await get("/auth/claims", owner.host).set("Cookie", owner.cookie).expect(200);
    expect(back.body.response.modules).toEqual(["billing", "hotel", "platform"]);
  });

  it("rejects a payer from a different agency", async () => {
    const root = await as("root@example.com");
    const auth = { Cookie: root.cookie };
    const plan = await post("/platform/plans", root.host).set(auth).send({ key: "pro", name: "Pro" }).expect(201);
    const { createOrg } = await import("../../../src/models/org.model");
    const globex = await createOrg({ type: "AGENCY", name: "Globex", slug: "globex" });
    await put(`/platform/orgs/${tree.nova.id}/subscription`, root.host).set(auth).send({ planId: plan.body.response.id, billedToOrgId: globex.id }).expect(400);
    await put(`/platform/orgs/${tree.nova.id}/subscription`, root.host).set(auth).send({ planId: plan.body.response.id, billedToOrgId: tree.acme.id }).expect(200);
  });
});

describe("templates", () => {
  it("creates a module template, and built-in ones are locked", async () => {
    const root = await as("root@example.com");
    const auth = { Cookie: root.cookie };
    const list = await get("/platform/templates", root.host).set(auth).expect(200);
    const owner = list.body.response.find((t: { key: string }) => t.key === "OWNER");
    await patch(`/platform/templates/${owner.id}`, root.host).set(auth).send({ name: "Boss" }).expect(409);
    await post("/platform/templates", root.host).set(auth).send({ key: "auditor", name: "Auditor" }).expect(201);
    await post("/platform/templates", root.host).set(auth).send({ key: "auditor", name: "Again" }).expect(409);
  });
});
