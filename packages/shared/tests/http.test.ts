import express, { type Request, type Response } from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { z, ZodError } from "zod";
import { ApiError, createErrorHandler, getTransactionId, notFoundHandler, transactionIdMiddleware, validate, verifyOrigin } from "../src";

const logger = { error: vi.fn() } as never;

function appWith(setup: (app: express.Express) => void, production = false) {
  const app = express();
  app.use(transactionIdMiddleware);
  app.use(express.json({ limit: "1kb" }));
  setup(app);
  app.use(notFoundHandler);
  app.use(createErrorHandler({ logger, production }));
  return app;
}

describe("transactionIdMiddleware", () => {
  const app = appWith((a) => a.get("/t", (req: Request, res: Response) => void res.json({ req: req.transactionId, ctx: getTransactionId() })));

  it("keeps a valid UUID from the caller, and exposes it everywhere", async () => {
    const id = "123e4567-e89b-42d3-a456-426614174000";
    const res = await request(app).get("/t").set("X-Transaction-Id", id).expect(200);
    expect(res.headers["x-transaction-id"]).toBe(id);
    expect(res.body).toEqual({ req: id, ctx: id });
  });

  it("replaces anything that is not a UUID, so logs cannot be injected", async () => {
    const res = await request(app).get("/t").set("X-Transaction-Id", "evil <script> line").expect(200);
    expect(res.headers["x-transaction-id"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.headers["x-transaction-id"]).not.toContain("evil");
  });

  it("generates a different id per request", async () => {
    const a = await request(app).get("/t");
    const b = await request(app).get("/t");
    expect(a.headers["x-transaction-id"]).not.toBe(b.headers["x-transaction-id"]);
  });
});

describe("error handler", () => {
  const boom = (err: unknown) => appWith((a) => a.get("/e", () => { throw err; }));
  const envelope = async (err: unknown, production = false) => {
    const app = production ? appWith((a) => a.get("/e", () => { throw err; }), true) : boom(err);
    return request(app).get("/e");
  };

  it("passes an ApiError through with its status, message and details", async () => {
    const res = await envelope(new ApiError(418, "teapot", { a: 1 }));
    expect(res.status).toBe(418);
    expect(res.body.context).toMatchObject({ statusCode: 418, message: "teapot", apiPath: "/e" });
    expect(res.body.response).toEqual({ a: 1 });
    expect(res.body.context.transactionId).toBe(res.headers["x-transaction-id"]);
  });

  it("turns a ZodError into a 400 with a field list", async () => {
    const err = (() => { try { z.object({ email: z.email() }).parse({ email: "x" }); } catch (e) { return e; } })();
    expect(err).toBeInstanceOf(ZodError);
    const res = await envelope(err);
    expect(res.status).toBe(400);
    expect(res.body.response).toEqual([{ field: "email", message: expect.any(String) }]);
  });

  it("maps Prisma unique (409, naming the field) and not-found (404)", async () => {
    expect((await envelope({ code: "P2002", meta: { target: ["email"] } })).body.context.message).toBe("Duplicate value for: email");
    expect((await envelope({ code: "P2002" })).status).toBe(409);
    expect((await envelope({ code: "P2025" })).status).toBe(404);
  });

  it("hides internals in production and shows the message in development", async () => {
    const dev = await envelope(new Error("secret db password"));
    expect(dev.status).toBe(500);
    expect(dev.body.context.message).toBe("secret db password");
    const prod = await envelope(new Error("secret db password"), true);
    expect(prod.status).toBe(500);
    expect(prod.body.context.message).toBe("Internal server error");
    expect(JSON.stringify(prod.body)).not.toContain("secret");
  });

  it("answers bad JSON with 400 and an oversized body with 413", async () => {
    const app = appWith((a) => a.post("/p", (_q, r) => void r.json({})));
    expect((await request(app).post("/p").set("content-type", "application/json").send("{bad")).status).toBe(400);
    expect((await request(app).post("/p").set("content-type", "application/json").send(JSON.stringify({ x: "y".repeat(2000) }))).status).toBe(413);
  });

  it("unknown routes are 404 in the standard envelope", async () => {
    const res = await request(appWith(() => {})).get("/nope").expect(404);
    expect(res.body.context.message).toBe("Route not found: GET /nope");
    expect(res.body.response).toBeNull();
  });
});

describe("verifyOrigin", () => {
  const app = appWith((a) => {
    a.use(verifyOrigin);
    a.all("/x", (_q, r) => void r.json({ ok: true }));
  });
  const post = (origin?: string, referer?: string) => {
    const r = request(app).post("/x").set("Host", "acme.localhost");
    if (origin) r.set("Origin", origin);
    if (referer) r.set("Referer", referer);
    return r;
  };

  it("lets safe methods through without an Origin", async () => {
    await request(app).get("/x").set("Host", "acme.localhost").expect(200);
    await request(app).head("/x").set("Host", "acme.localhost").expect(200);
  });

  it("accepts a state-changing call from the same host, via Origin or Referer", async () => {
    await post("http://acme.localhost:8080").expect(200);
    await post(undefined, "http://acme.localhost/page").expect(200);
  });

  it("rejects a missing, foreign, lookalike or malformed origin", async () => {
    await post().expect(403);
    await post("http://evil.test").expect(403);
    await post("http://acme.localhost.evil.test").expect(403);
    await post("not a url").expect(403);
  });
});

describe("validate", () => {
  const app = appWith((a) => {
    a.post(
      "/v/:id",
      validate({ params: z.object({ id: z.uuid() }), query: z.object({ n: z.coerce.number().default(5) }), body: z.object({ name: z.string().trim().min(1) }) }),
      (req, res) => void res.json({ params: req.params, query: req.query, body: req.body }),
    );
  });
  const id = "123e4567-e89b-42d3-a456-426614174000";

  it("replaces the request parts with the cleaned values (trim, coerce, defaults)", async () => {
    const res = await request(app).post(`/v/${id}`).send({ name: "  Ann  " }).expect(200);
    expect(res.body).toEqual({ params: { id }, query: { n: 5 }, body: { name: "Ann" } });
    expect((await request(app).post(`/v/${id}?n=9`).send({ name: "x" })).body.query.n).toBe(9);
  });

  it("rejects each part with a 400 and strips unknown body keys", async () => {
    expect((await request(app).post("/v/not-a-uuid").send({ name: "x" })).status).toBe(400);
    expect((await request(app).post(`/v/${id}`).send({ name: "" })).status).toBe(400);
    expect((await request(app).post(`/v/${id}`)).status).toBe(400); // no body at all
    expect((await request(app).post(`/v/${id}`).send({ name: "x", role: "SUPER_ADMIN" })).body.body).toEqual({ name: "x" });
  });
});
