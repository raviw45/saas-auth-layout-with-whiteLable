import request from "supertest";
import { describe, expect, it } from "vitest";
import { app } from "../../helpers/http";
import { env } from "../../../src/config/env";
import { createPlan } from "../../../src/models/plan.model";
import { orgTree } from "../../helpers/authz";

// What the billing service sends: no tenant host (Host is an address), no Origin, just the internal key
const call = (method: "get" | "put", path: string) => request(app)[method](path).set("Host", "127.0.0.1:4000").set("x-internal-key", env.INTERNAL_SERVICE_KEY);

describe("service-to-service API", () => {
  it("refuses callers without the key, as if the route did not exist", async () => {
    await request(app).get("/internal/plans/" + crypto.randomUUID()).set("Host", "127.0.0.1").expect(404);
    await request(app).get("/internal/plans/" + crypto.randomUUID()).set("Host", "127.0.0.1").set("x-internal-key", "x".repeat(64)).expect(404);
  });

  it("serves org and plan details without a tenant host", async () => {
    const { west } = await orgTree();
    const plan = await createPlan({ key: "pro", name: "Pro", priceMinor: 500 });
    const org = await call("get", `/internal/orgs/${west.id}`).expect(200);
    expect(org.body.response).toMatchObject({ id: west.id, path: "/acme/acme-west", rootOrgId: west.rootOrgId });
    const p = await call("get", `/internal/plans/${plan.id}`).expect(200);
    expect(p.body.response).toMatchObject({ key: "pro", priceMinor: 500, isActive: true, isPublic: true });
    await call("get", `/internal/plans/${crypto.randomUUID()}`).expect(404);
  });

  it("activates a subscription (a state-changing call with no Origin) and it shows in claims", async () => {
    const { acme, nova } = await orgTree();
    const plan = await createPlan({ key: "pro", name: "Pro" });
    await call("put", `/internal/subscriptions/${nova.id}`)
      .send({ planId: plan.id, status: "ACTIVE", billedToOrgId: acme.id, provider: "mock", currentPeriodEnd: new Date(Date.now() + 86400_000).toISOString() })
      .expect(200);
    const { findSubscription } = await import("../../../src/models/plan.model");
    expect(await findSubscription(nova.id)).toMatchObject({ planId: plan.id, status: "ACTIVE", billedToOrgId: acme.id, provider: "mock" });
  });

  it("does not expose introspection to a service call: that needs a user's cookie and tenant host", async () => {
    await call("get", "/internal/introspect").expect(404); // unknown tenant host
  });
});
