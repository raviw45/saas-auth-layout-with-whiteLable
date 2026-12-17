import { describe, expect, it } from "vitest";
import { buildResponse, createLogger, getTransactionId, runWithTransactionId } from "../src";

describe("request context", () => {
  it("is visible inside the callback, across awaits, and gone outside", async () => {
    expect(getTransactionId()).toBeUndefined();
    await runWithTransactionId("t-1", async () => {
      await new Promise((r) => setTimeout(r, 5));
      expect(getTransactionId()).toBe("t-1");
    });
    expect(getTransactionId()).toBeUndefined();
  });

  it("keeps concurrent requests apart", async () => {
    const seen = await Promise.all(["a", "b", "c"].map((id) => runWithTransactionId(id, async () => { await new Promise((r) => setTimeout(r, 10 - id.charCodeAt(0) % 5)); return getTransactionId(); })));
    expect(seen).toEqual(["a", "b", "c"]);
  });
});

describe("buildResponse", () => {
  it("uses the context id, falling back to the request's", () => {
    const req = { transactionId: "from-req", originalUrl: "/x?y=1" } as never;
    expect(buildResponse(req, 200, "ok", { a: 1 })).toMatchObject({ context: { transactionId: "from-req", apiPath: "/x?y=1", statusCode: 200, message: "ok" }, response: { a: 1 } });
    runWithTransactionId("from-ctx", () => expect(buildResponse(req, 404, "no").context.transactionId).toBe("from-ctx"));
    expect(buildResponse(req, 404, "no").response).toBeNull();
  });
});

describe("createLogger", () => {
  it("names the service and picks the level from the environment", () => {
    const prod = createLogger({ service: "svc", production: true });
    expect(prod.level).toBe("info");
    expect(prod.bindings()).toMatchObject({ service: "svc" });
    expect(createLogger({ service: "svc", production: false }).level).toBe("debug");
  });
});
