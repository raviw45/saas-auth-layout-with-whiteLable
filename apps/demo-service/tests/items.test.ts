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

describe("input edge cases", () => {
  it("trims names, stores optional description, and can clear it with null", async () => {
    const c = await call("post", "/items").send({ name: "  Padded  ", description: "d" }).expect(201);
    expect(c.body.response.name).toBe("Padded");
    const u = await call("patch", `/items/${c.body.response.id}`).send({ description: null }).expect(200);
    expect(u.body.response.description).toBeNull();
    expect(u.body.response.name).toBe("Padded");
  });

  it("refuses an empty update, over-long fields and unknown ids", async () => {
    const c = await call("post", "/items").send({ name: "x" }).expect(201);
    await call("patch", `/items/${c.body.response.id}`).send({}).expect(400);
    await call("post", "/items").send({ name: "n".repeat(101) }).expect(400);
    await call("post", "/items").send({ name: "ok", description: "d".repeat(501) }).expect(400);
    await call("patch", `/items/${crypto.randomUUID()}`).send({ name: "y" }).expect(404);
    await call("delete", `/items/${crypto.randomUUID()}`).expect(404);
  });

  it("ignores attempts to set org, creator or id", async () => {
    const res = await call("post", "/items").send({ name: "x", orgId: "someone-else", createdBy: "admin", id: "00000000-0000-4000-8000-000000000000" }).expect(201);
    expect(res.body.response).toMatchObject({ orgId: "org-a", createdBy: "u1" });
    expect(res.body.response.id).not.toBe("00000000-0000-4000-8000-000000000000");
  });

  it("rejects malformed JSON (400) and oversized bodies (413)", async () => {
    await call("post", "/items").set("content-type", "application/json").send("{oops").expect(400);
    await call("post", "/items").send({ name: "x", description: "y".repeat(20_000) }).expect(413);
  });

  it("lists newest first and honours limit", async () => {
    for (const n of ["one", "two", "three"]) await call("post", "/items").send({ name: n }).expect(201);
    const all = (await call("get", "/items")).body.response.map((i: { name: string }) => i.name);
    expect(all).toEqual(["three", "two", "one"]);
    expect((await call("get", "/items?limit=2")).body.response).toHaveLength(2);
    await call("get", "/items?limit=0").expect(400);
    await call("get", "/items?limit=101").expect(400);
  });
});

describe("cross-org write isolation", () => {
  it("another org cannot update an item, and the owner's data is unchanged", async () => {
    const c = await call("post", "/items").send({ name: "mine" }).expect(201);
    await call("patch", `/items/${c.body.response.id}`, claims({ org: "org-b" })).send({ name: "hijacked" }).expect(404);
    expect((await call("get", `/items/${c.body.response.id}`)).body.response.name).toBe("mine");
  });
});

describe("authorization matrix", () => {
  const cases: [string, "get" | "post" | "patch" | "delete", string][] = [
    ["demo.item.read", "get", "/items"],
    ["demo.item.create", "post", "/items"],
    ["demo.item.update", "patch", "/items/00000000-0000-4000-8000-000000000001"],
    ["demo.item.delete", "delete", "/items/00000000-0000-4000-8000-000000000001"],
  ];
  it.each(cases)("%s guards %s %s (and a manage-only grant is not enough on its own)", async (_perm, method, path) => {
    const none = claims({ permissions: [] });
    expect((await call(method, path, none).send({ name: "x" })).status).toBe(403);
    const manageOnly = claims({ permissions: ["demo.item.manage"] });
    expect((await call(method, path, manageOnly).send({ name: "x" })).status).toBe(403); // the auth service expands MANAGE into the four keys; services check exact keys
  });
});
