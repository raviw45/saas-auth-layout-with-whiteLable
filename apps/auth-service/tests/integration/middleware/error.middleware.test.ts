import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { app as realApp, post } from "../../helpers/http";
import { ApiError } from "../../../src/utils/api-error";
import { errorHandler } from "../../../src/middleware/error.middleware";
import { notFoundHandler } from "../../../src/middleware/not-found.middleware";
import { transactionIdMiddleware } from "../../../src/middleware/transaction-id.middleware";

// A tiny app whose only routes throw, so each error type can be checked on its own.
function appThatThrows(error: unknown) {
  const app = express();
  app.use(transactionIdMiddleware);
  app.get("/boom", () => {
    throw error;
  });
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

const UUID = "123e4567-e89b-42d3-a456-426614174000";

describe("error responses use the standard envelope", () => {
  it("shapes an ApiError with its details", async () => {
    const res = await request(appThatThrows(new ApiError(409, "Taken", { field: "slug" }))).get("/boom").expect(409);

    expect(res.body.response).toEqual({ field: "slug" });
    expect(res.body.context).toMatchObject({ statusCode: 409, message: "Taken", apiPath: "/boom" });
    expect(typeof res.body.context.timestamp).toBe("string");
  });

  it("maps Prisma's unique-constraint error to 409", async () => {
    const error = Object.assign(new Error("x"), { code: "P2002", meta: { target: ["email"] } });
    const res = await request(appThatThrows(error)).get("/boom").expect(409);
    expect(res.body.context.message).toBe("Duplicate value for: email");
  });

  it("maps Prisma's record-not-found error to 404", async () => {
    const error = Object.assign(new Error("x"), { code: "P2025" });
    await request(appThatThrows(error)).get("/boom").expect(404);
  });

  it("turns an unexpected error into a 500 without a stack trace", async () => {
    const res = await request(appThatThrows(new Error("db exploded"))).get("/boom").expect(500);
    expect(JSON.stringify(res.body)).not.toContain("at ");
    expect(res.body.response).toBeNull();
  });

  it("answers an unknown route with a 404 envelope", async () => {
    const res = await request(appThatThrows(new Error("unused"))).get("/nope").expect(404);
    expect(res.body.context.message).toBe("Route not found: GET /nope");
  });
});

describe("on the real app", () => {
  it("lists the invalid fields when validation fails", async () => {
    const res = await post("/auth/login").send({ email: "not-an-email" }).expect(400);

    expect(res.body.context.message).toBe("Validation failed");
    expect(res.body.response.map((f: { field: string }) => f.field).sort()).toEqual(["email", "password"]);
  });

  it("rejects malformed JSON with 400", async () => {
    const res = await post("/auth/login")
      .set("Content-Type", "application/json")
      .send("{ not json")
      .expect(400);
    expect(res.body.context.message).toBe("Invalid JSON in request body");
  });

  it("rejects an oversized body with 413", async () => {
    await post("/auth/login").send({ email: "a@example.com", password: "x".repeat(20_000) }).expect(413);
  });
});

describe("transaction id", () => {
  it("generates one, returns it in the header, and puts the same id in the body", async () => {
    const res = await request(realApp).get("/health").expect(200);
    const header = res.headers["x-transaction-id"];
    expect(header).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.body.context.transactionId).toBe(header);
  });

  it("keeps a valid id sent by the client", async () => {
    const res = await request(realApp).get("/health").set("X-Transaction-Id", UUID).expect(200);
    expect(res.headers["x-transaction-id"]).toBe(UUID);
  });

  it("replaces an id that is not a UUID", async () => {
    const res = await request(realApp).get("/health").set("X-Transaction-Id", "evil\\ninjected log line").expect(200);
    expect(res.headers["x-transaction-id"]).not.toContain("evil");
  });
});
