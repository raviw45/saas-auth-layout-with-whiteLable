import { createServer, type Server } from "node:http";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { signClaims, type Claims } from "@platform/shared";
import { buildApp } from "../src/app";
import { prisma } from "../src/prisma";
import { MOCK_SIGNATURE_HEADER, signMockBody } from "../src/providers/mock";
import { provider } from "../src/providers";

const SECRET = "s".repeat(40);
const WEBHOOK_SECRET = "w".repeat(32);
const PAID_PLAN = "11111111-1111-4111-8111-111111111111";
const FREE_PLAN = "22222222-2222-4222-8222-222222222222";
const YEAR_PLAN = "44444444-4444-4444-8444-444444444444";
const HIDDEN_PLAN = "33333333-3333-4333-8333-333333333333";
const ACME = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const WEST = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const OTHER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

// Stand-in for auth-service /internal/*
const plans: Record<string, object> = {
  [PAID_PLAN]: { id: PAID_PLAN, key: "pro", name: "Pro", priceMinor: 99900, currency: "INR", interval: "MONTH", isActive: true, isPublic: true },
  [FREE_PLAN]: { id: FREE_PLAN, key: "free", name: "Free", priceMinor: 0, currency: "INR", interval: "MONTH", isActive: true, isPublic: true },
  [YEAR_PLAN]: { id: YEAR_PLAN, key: "annual", name: "Annual", priceMinor: 999000, currency: "INR", interval: "YEAR", isActive: true, isPublic: true },
  [HIDDEN_PLAN]: { id: HIDDEN_PLAN, key: "deal", name: "Deal", priceMinor: 100, currency: "INR", interval: "YEAR", isActive: true, isPublic: false },
};
const orgs: Record<string, object> = {
  [ACME]: { id: ACME, name: "Acme", type: "AGENCY", path: "/acme", rootOrgId: ACME, isWhiteLabel: false },
  [WEST]: { id: WEST, name: "West", type: "BRANCH", path: "/acme/west", rootOrgId: ACME, isWhiteLabel: false },
  [OTHER]: { id: OTHER, name: "Other", type: "AGENCY", path: "/acme-corp", rootOrgId: OTHER, isWhiteLabel: false }, // prefix trap
};
let activations: { orgId: string; body: Record<string, unknown> }[] = [];
let authDown = false;
let authStub: Server;

beforeAll(async () => {
  authStub = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.headers["x-internal-key"] !== "k".repeat(40)) return void res.writeHead(404).end("{}");
    const [, , kind, id] = (req.url ?? "").split("/");
    const send = (data: object | undefined) => (data ? res.end(JSON.stringify({ context: {}, response: data })) : res.writeHead(404).end("{}"));
    if (req.method === "GET" && kind === "plans") return send(plans[id!]);
    if (req.method === "GET" && kind === "orgs") return send(orgs[id!]);
    if (req.method === "PUT" && kind === "subscriptions") {
      if (authDown) return void res.writeHead(500).end("{}");
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        activations.push({ orgId: id!, body: JSON.parse(raw) });
        res.end(JSON.stringify({ context: {}, response: {} }));
      });
      return;
    }
    res.writeHead(404).end("{}");
  });
  await new Promise<void>((r) => authStub.listen(47011, "127.0.0.1", r));
});
afterAll(async () => {
  authStub.close();
  await prisma.$disconnect();
});
beforeEach(async () => {
  await prisma.payment.deleteMany();
  activations = [];
  authDown = false;
});

const app = buildApp();
const claims = (over: Partial<Claims> = {}): Claims => ({ sub: "u1", org: ACME, orgPath: "/acme", orgRole: "OWNER", permissions: ["billing.subscription.manage", "billing.payment.read"], modules: ["billing", "platform"], sv: 0, av: 1, ...over });
const call = (method: "get" | "post", path: string, c: Claims = claims()) => request(app)[method](path).set(signClaims(c, SECRET, method.toUpperCase()));
const webhook = (body: object, secret = WEBHOOK_SECRET) => {
  const raw = JSON.stringify(body);
  return request(app).post("/webhooks/mock").set("content-type", "application/json").set(MOCK_SIGNATURE_HEADER, signMockBody(secret, raw)).send(raw);
};
const pay = async (planId = PAID_PLAN, orgId?: string, c = claims()) => {
  const res = await call("post", "/checkout", c).send({ planId, orgId }).expect(201);
  const payment = await prisma.payment.findUniqueOrThrow({ where: { id: res.body.response.paymentId } });
  return { res, payment };
};

describe("checkout", () => {
  it("creates a pending payment from the plan's own price and returns the provider's checkout URL", async () => {
    const { res, payment } = await pay();
    expect(res.body.response.checkoutUrl).toMatch(/^https:\/\/mock-pay/);
    expect(payment).toMatchObject({ status: "PENDING", orgId: ACME, payerOrgId: ACME, amountMinor: 99900, currency: "INR", planKey: "pro" });
    expect(activations).toHaveLength(0); // nothing is granted before the money arrives
  });

  it("needs billing.subscription.manage; read-only and Manager-level claims are refused", async () => {
    await call("post", "/checkout", claims({ permissions: ["billing.subscription.update", "billing.payment.read"] })).send({ planId: PAID_PLAN }).expect(403);
  });

  it("an agency can pay for an org beneath it, but not for a sibling prefix or a stranger", async () => {
    const { payment } = await pay(PAID_PLAN, WEST);
    expect(payment).toMatchObject({ orgId: WEST, payerOrgId: ACME });
    await call("post", "/checkout").send({ planId: PAID_PLAN, orgId: OTHER }).expect(404); // "/acme-corp" is not under "/acme"
    await call("post", "/checkout", claims({ org: WEST, orgPath: "/acme/west" })).send({ planId: PAID_PLAN, orgId: ACME }).expect(404); // never upward
  });

  it("refuses inactive-or-private plans and unknown plans", async () => {
    await call("post", "/checkout").send({ planId: HIDDEN_PLAN }).expect(400);
    await call("post", "/checkout").send({ planId: crypto.randomUUID() }).expect(404);
  });

  it("a free plan activates immediately with no provider", async () => {
    const { payment } = await pay(FREE_PLAN);
    expect(payment).toMatchObject({ status: "SUCCEEDED", provider: "none" });
    expect(activations).toHaveLength(1);
  });
});

describe("webhooks", () => {
  it("a signed success activates the subscription for the org and records who paid", async () => {
    const { payment } = await pay(PAID_PLAN, WEST);
    await webhook({ type: "payment.succeeded", ref: payment.providerRef, amountMinor: 99900, currency: "INR" }).expect(200);

    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe("SUCCEEDED");
    expect(activations).toHaveLength(1);
    expect(activations[0]).toMatchObject({ orgId: WEST, body: { planId: PAID_PLAN, status: "ACTIVE", billedToOrgId: ACME, provider: "mock" } });
    const end = new Date(activations[0]!.body.currentPeriodEnd as string).getTime();
    expect(end).toBeGreaterThan(Date.now() + 27 * 86400_000);
  });

  it("rejects a bad signature and changes nothing", async () => {
    const { payment } = await pay();
    await webhook({ type: "payment.succeeded", ref: payment.providerRef }, "x".repeat(32)).expect(401);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe("PENDING");
    expect(activations).toHaveLength(0);
  });

  it("a replay is harmless: same period end, still one payment row", async () => {
    const { payment } = await pay();
    const body = { type: "payment.succeeded", ref: payment.providerRef };
    await webhook(body).expect(200);
    await webhook(body).expect(200);
    expect(activations).toHaveLength(2); // re-sent on purpose, so a failed activation can be repaired...
    expect(activations[0]!.body.currentPeriodEnd).toBe(activations[1]!.body.currentPeriodEnd); // ...without extending the term
    expect(await prisma.payment.count()).toBe(1);
  });

  it("a wrong amount does not grant the plan", async () => {
    const { payment } = await pay();
    await webhook({ type: "payment.succeeded", ref: payment.providerRef, amountMinor: 1, currency: "INR" }).expect(200);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe("FAILED");
    expect(activations).toHaveLength(0);
  });

  it("a failure marks the payment failed, and a late failure cannot undo a success", async () => {
    const a = (await pay()).payment;
    await webhook({ type: "payment.failed", ref: a.providerRef }).expect(200);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("FAILED");

    const b = (await pay()).payment;
    await webhook({ type: "payment.succeeded", ref: b.providerRef }).expect(200);
    await webhook({ type: "payment.failed", ref: b.providerRef }).expect(200);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: b.id } })).status).toBe("SUCCEEDED");
  });

  it("asks the provider to retry (5xx) when the auth service cannot activate, and the retry then succeeds", async () => {
    const { payment } = await pay();
    authDown = true;
    await webhook({ type: "payment.succeeded", ref: payment.providerRef }).expect(502);
    authDown = false;
    await webhook({ type: "payment.succeeded", ref: payment.providerRef }).expect(200);
    expect(activations).toHaveLength(1);
  });

  it("ignores unknown references and other providers", async () => {
    await webhook({ type: "payment.succeeded", ref: "mock_nope" }).expect(200);
    await request(app).post("/webhooks/stripe").set("content-type", "application/json").send("{}").expect(404);
  });
});

describe("payments", () => {
  it("lists only payments the org made or received, and hides everyone else's", async () => {
    await pay(PAID_PLAN, WEST);
    expect((await call("get", "/payments")).body.response).toHaveLength(1); // payer
    expect((await call("get", "/payments", claims({ org: WEST, orgPath: "/acme/west" }))).body.response).toHaveLength(1); // beneficiary
    expect((await call("get", "/payments", claims({ org: OTHER, orgPath: "/acme-corp" }))).body.response).toHaveLength(0);
    const id = (await call("get", "/payments")).body.response[0].id;
    await call("get", `/payments/${id}`, claims({ org: OTHER, orgPath: "/acme-corp" })).expect(404);
  });

  it("needs gateway claims", async () => {
    await request(app).get("/payments").expect(401);
  });
});

describe("more checkout cases", () => {
  it("validates the request body", async () => {
    await call("post", "/checkout").send({}).expect(400);
    await call("post", "/checkout").send({ planId: "nope" }).expect(400);
    await call("post", "/checkout").send({ planId: PAID_PLAN, orgId: "nope" }).expect(400);
    expect(await prisma.payment.count()).toBe(0);
  });

  it("buying for your own org by id behaves like omitting it", async () => {
    const { payment } = await pay(PAID_PLAN, ACME);
    expect(payment).toMatchObject({ orgId: ACME, payerOrgId: ACME });
  });

  it("a yearly plan gives a year", async () => {
    const { payment } = await pay(YEAR_PLAN);
    await webhook({ type: "payment.succeeded", ref: payment.providerRef }).expect(200);
    expect(new Date(activations[0]!.body.currentPeriodEnd as string).getTime()).toBeGreaterThan(Date.now() + 364 * 86400_000);
  });

  it("an unknown plan or org lookup failure never creates a payment row", async () => {
    await call("post", "/checkout").send({ planId: crypto.randomUUID() }).expect(404);
    await call("post", "/checkout").send({ planId: PAID_PLAN, orgId: crypto.randomUUID() }).expect(404);
    expect(await prisma.payment.count()).toBe(0);
  });

  it("a provider outage answers 502 and leaves no payable PENDING payment", async () => {
    vi.spyOn(provider, "createCheckout").mockRejectedValueOnce(new Error("provider down"));
    await call("post", "/checkout").send({ planId: PAID_PLAN }).expect(502);
    const rows = await prisma.payment.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "FAILED", providerRef: null });
  });
});

describe("webhook input handling", () => {
  const signed = (raw: string) => request(app).post("/webhooks/mock").set("content-type", "application/json").set(MOCK_SIGNATURE_HEADER, signMockBody(WEBHOOK_SECRET, raw)).send(raw);

  it("an authentic but unreadable payload is a 400, not a 500", async () => {
    await signed("{not json").expect(400);
  });

  it("an empty body is refused", async () => {
    await request(app).post("/webhooks/mock").expect(400);
  });

  it("events we do not model are acknowledged and ignored", async () => {
    const res = await signed(JSON.stringify({ type: "something.else", ref: "x" })).expect(200);
    expect(res.body.response).toEqual({ handled: false });
    await signed(JSON.stringify({ type: "payment.succeeded" })).expect(200); // no reference
  });

  it("a missing signature is 401", async () => {
    await request(app).post("/webhooks/mock").set("content-type", "application/json").send("{}").expect(401);
  });

  it("webhooks do not need (and ignore) gateway claims", async () => {
    const { payment } = await pay();
    await webhook({ type: "payment.succeeded", ref: payment.providerRef }).set(signClaims(claims({ permissions: [] }), SECRET, "POST")).expect(200);
    expect(activations).toHaveLength(1);
  });
});

describe("payment queries", () => {
  it("returns one payment to its payer, honours limit, and validates it", async () => {
    const a = (await pay()).payment;
    await pay();
    expect((await call("get", `/payments/${a.id}`)).body.response.id).toBe(a.id);
    expect((await call("get", "/payments?limit=1")).body.response).toHaveLength(1);
    await call("get", "/payments?limit=0").expect(400);
    await call("get", "/payments?limit=1000").expect(400);
    await call("get", "/payments/not-a-uuid").expect(400);
    await call("get", `/payments/${crypto.randomUUID()}`).expect(404);
  });

  it("listing needs billing.payment.read", async () => {
    await call("get", "/payments", claims({ permissions: [] })).expect(403);
  });

  it("newest first", async () => {
    const first = (await pay()).payment;
    const second = (await pay()).payment;
    expect((await call("get", "/payments")).body.response.map((p: { id: string }) => p.id)).toEqual([second.id, first.id]);
  });
});
