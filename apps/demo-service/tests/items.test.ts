import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { signClaims, type Claims } from "@platform/shared";
import { buildApp } from "../src/app";
import { prisma } from "../src/prisma";

const SECRET = "s".repeat(40);
const app = buildApp();

const ALL = ["read", "create", "update", "delete"].map((a) => `demo.item.${a}`);
const claims = (over: Partial<Claims> = {}): Claims => ({ sub: "u1", org: "org-a", orgPath: "/a", orgRole: "ADMIN", permissions: ALL, modules: ["demo"], sv: 0, av: 1, ...over });

// What the gateway would attach
const call = (method: "get" | "post" | "patch" | "delete", path: string, c: Claims = claims()) =>
  request(app)[method](path).set(signClaims(c, SECRET, method.toUpperCase()));

beforeEach(async () => {
  await prisma.item.deleteMany();
});
afterAll(() => prisma.$disconnect());

describe("trust", () => {
  it("rejects calls that did not come through the gateway", async () => {
    await request(app).get("/items").expect(401);
    const bad = signClaims(claims(), "x".repeat(40), "GET");
    await request(app).get("/items").set(bad).expect(401);
  });
  it("keeps /health open", async () => {
    await request(app).get("/health").expect(200);
  });
});

describe("items CRUD", () => {
  it("creates, reads, updates and deletes", async () => {
    const created = await call("post", "/items").send({ name: "First", description: "d" }).expect(201);
    const id = created.body.response.id;
    expect(created.body.response).toMatchObject({ orgId: "org-a", createdBy: "u1", name: "First" });

    await call("get", `/items/${id}`).expect(200);
    const list = await call("get", "/items").expect(200);
    expect(list.body.response).toHaveLength(1);
    const upd = await call("patch", `/items/${id}`).send({ name: "Renamed" }).expect(200);
    expect(upd.body.response.name).toBe("Renamed");
    await call("delete", `/items/${id}`).expect(204);
    await call("get", `/items/${id}`).expect(404);
  });

  it("validates input", async () => {
    await call("post", "/items").send({ name: "" }).expect(400);
    await call("get", "/items/not-a-uuid").expect(400);
  });
});

describe("authorization", () => {
  it("each action needs its own permission key", async () => {
    const readOnly = claims({ permissions: ["demo.item.read"] });
    await call("get", "/items", readOnly).expect(200);
    await call("post", "/items", readOnly).send({ name: "x" }).expect(403);
    const created = await call("post", "/items").send({ name: "x" }).expect(201);
    await call("patch", `/items/${created.body.response.id}`, readOnly).send({ name: "y" }).expect(403);
    await call("delete", `/items/${created.body.response.id}`, readOnly).expect(403);
  });

  it("an org can never see another org's items", async () => {
    const created = await call("post", "/items").send({ name: "secret" }).expect(201);
    const other = claims({ org: "org-b" });
    await call("get", `/items/${created.body.response.id}`, other).expect(404);
    await call("delete", `/items/${created.body.response.id}`, other).expect(404);
    expect((await call("get", "/items", other)).body.response).toEqual([]);
  });
});
