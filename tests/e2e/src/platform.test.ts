import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Browser, webhook } from "./client";
import { secrets, startStack, stopStack } from "./stack";
import { execFileSync } from "node:child_process";

const sql = (db: string, q: string) => execFileSync("docker", ["exec", "auth-app-postgres-1", "psql", "-U", "authapp", "-d", db, "-tAc", q]).toString().trim();

beforeAll(async () => {
  await startStack();
}, 180_000);
afterAll(() => stopStack());

describe("the whole product, through the gateway", () => {
  let admin: Browser; // User A: ADMIN, SUBTREE at Acme
  let itemId: string;

  it("signs in through the gateway and lands on the tenant", async () => {
    admin = await new Browser().signIn("usera@example.com");
    expect(admin.host).toBe("acme.localhost");
    const claims = await admin.get("/auth/claims");
    expect(claims.status).toBe(200);
    expect(claims.body.response).toMatchObject({ orgRole: "ADMIN", orgPath: "/acme" });
    expect(claims.body.response.modules).toEqual(["billing", "demo", "platform"]);
    expect(claims.body.response.permissions).toContain("demo.item.create");
  });

  it("serves domain data only to signed-in users of a plan that includes the module", async () => {
    expect((await new Browser().get("/api/demo/items", { host: "acme.localhost" })).status).toBe(401);
    const created = await admin.post("/api/demo/items", { name: "first", description: "end to end" });
    expect(created.status).toBe(201);
    itemId = created.body.response.id;
    expect(created.body.response.orgId).toBe(JSON.parse(JSON.stringify((await admin.get("/auth/claims")).body.response.org)));
    expect((await admin.get(`/api/demo/items/${itemId}`)).status).toBe(200);
    expect((await admin.patch(`/api/demo/items/${itemId}`, { name: "renamed" })).body.response.name).toBe("renamed");
    expect((await admin.get("/api/demo/items")).body.response).toHaveLength(1);
  });

  it("carries one transaction id across the gateway and back", async () => {
    const res = await admin.get("/api/demo/items", { headers: { "x-transaction-id": "123e4567-e89b-42d3-a456-426614174000" } });
    expect(res.headers["x-transaction-id"]).toBe("123e4567-e89b-42d3-a456-426614174000");
    expect(res.body.context.transactionId).toBe("123e4567-e89b-42d3-a456-426614174000");
  });

  it("blocks cross-site writes and direct access to internal services", async () => {
    expect((await admin.post("/api/demo/items", { name: "x" }, { origin: "http://evil.test" })).status).toBe(403);
    const direct = await new Browser().get("/items", { host: "x.localhost" }).catch(() => null);
    expect(direct?.status).toBe(404); // the gateway has no such route
    expect((await admin.get("/internal/introspect")).status).toBe(404);
  });

  it("gives a branch manager create/update but not delete, in their own org's data", async () => {
    const manager = await new Browser().signIn("userb@example.com");
    expect(manager.host).toBe("acme-west.localhost");
    expect((await manager.post("/api/demo/items", { name: "from west" })).status).toBe(201);
    const list = (await manager.get("/api/demo/items")).body.response;
    expect(list).toHaveLength(1); // not Acme's item
    expect((await manager.del(`/api/demo/items/${list[0].id}`)).status).toBe(403);
    expect((await manager.del(`/api/demo/items/${itemId}`)).status).toBe(403);
  });

  it("an agency without the module is refused, and cannot see anyone's data", async () => {
    const globex = await new Browser().signIn("userc@example.com");
    expect((await globex.get("/api/demo/items")).status).toBe(403);
  });

  it("a role created by an org admin changes what a member can do, immediately", async () => {
    const member = await new Browser().signIn("userb@example.com");
    const west = (await admin.get("/auth/orgs")).body.response.find((o: { slug: string }) => o.slug === "acme-west");
    const perms = await admin.get("/platform/modules"); // not a superadmin: 404
    expect(perms.status).toBe(404);

    const root = await new Browser().signIn("admin@example.com");
    const modules = (await root.get("/platform/modules")).body.response;
    const demo = modules.find((m: { key: string }) => m.key === "demo");
    const deleteId = demo.resources[0].permissions.find((p: { action: string }) => p.action === "DELETE").id;

    const role = await admin.post(`/orgs/${west.id}/roles`, { name: "Item remover", permissionIds: [deleteId] });
    expect(role.status).toBe(201);
    const userB = (await admin.get(`/orgs/${west.id}/members`)).body.response[0].userId;
    expect((await admin.put(`/orgs/${west.id}/members/${userB}/roles`, { roleIds: [role.body.response.id] })).status).toBe(200);

    const mine = (await member.get("/api/demo/items")).body.response[0].id;
    expect((await member.del(`/api/demo/items/${mine}`)).status).toBe(204);
  });

  it("a superadmin's kill switch takes effect on the very next request, and can be undone", async () => {
    const root = await new Browser().signIn("admin@example.com");
    const acme = (await admin.get("/auth/orgs")).body.response.find((o: { slug: string }) => o.slug === "acme").id;
    const demo = (await root.get("/platform/modules")).body.response.find((m: { key: string }) => m.key === "demo").id;
    expect((await root.put(`/platform/orgs/${acme}/modules/${demo}`, { enabled: false })).status).toBe(204);
    expect((await admin.get("/api/demo/items")).status).toBe(403);
    expect((await root.del(`/platform/orgs/${acme}/modules/${demo}`)).status).toBe(204);
    expect((await admin.get("/api/demo/items")).status).toBe(200);
  });

  it("buying a plan: checkout, forged webhook ignored, signed webhook activates, replay is harmless", async () => {
    const root = await new Browser().signIn("admin@example.com");
    const demoId = (await root.get("/platform/modules")).body.response.find((m: { key: string }) => m.key === "demo").id;
    const plan = (await root.post("/platform/plans", { key: "gold", name: "Gold", priceMinor: 49900 })).body.response;
    expect((await root.put(`/platform/plans/${plan.id}/modules`, { modules: [{ moduleId: demoId }] })).status).toBe(204);

    const nova = (await admin.get("/auth/orgs")).body.response.find((o: { slug: string }) => o.slug === "nova").id;
    const checkout = await admin.post("/api/billing/checkout", { planId: plan.id, orgId: nova });
    expect(checkout.status).toBe(201);
    const paymentId = checkout.body.response.paymentId;
    const ref = sql("billing_service", `select "providerRef" from payments where id='${paymentId}'`);
    const event = { type: "payment.succeeded", ref, amountMinor: 49900, currency: "INR" };
    const { webhook: secret } = secrets();

    expect((await webhook(admin, secret, event, "deadbeef")).status).toBe(401);
    expect(sql("authapp", `select count(*) from subscriptions where "orgId"='${nova}'`)).toBe("0");
    expect((await webhook(admin, secret, event)).status).toBe(200);
    expect((await webhook(admin, secret, event)).status).toBe(200);
    expect(sql("authapp", `select status||'/'||provider from subscriptions where "orgId"='${nova}'`)).toBe("ACTIVE/mock");
    expect((await admin.get(`/api/billing/payments/${paymentId}`)).body.response.status).toBe("SUCCEEDED");
    expect(sql("billing_service", `select count(*) from payments where "providerRef"='${ref}'`)).toBe("1");
  });

  it("billing is permission-gated and tenant-scoped", async () => {
    const manager = await new Browser().signIn("userb@example.com");
    expect((await manager.post("/api/billing/checkout", { planId: crypto.randomUUID() })).status).toBe(403);
    const other = await new Browser().signIn("userc@example.com");
    expect((await other.get("/api/billing/payments")).body.response).toEqual([]);
  });

  it("logout everywhere cuts off API access at the gateway", async () => {
    const s = await new Browser().signIn("usera@example.com");
    expect((await s.get("/api/demo/items")).status).toBe(200);
    expect((await s.post("/auth/logout-all")).status).toBe(204);
    expect((await admin.get("/api/demo/items")).status).toBe(401); // the other session too
  });
});
