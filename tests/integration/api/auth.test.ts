import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { env } from "../../../src/config/env";
import { prisma } from "../../../src/utils/prisma";
import { registerUser } from "../../../src/service/auth.service";
import { assignMembership } from "../../../src/models/membership.model";
import { createOrg } from "../../../src/models/org.model";
import { AUTH, app, cookieHeader, get, hostOf, post, refreshCookie, setCookies } from "../../helpers/http";
import { followHandoff, startLogin } from "../../helpers/session";

// setup.ts empties Postgres and Redis before each test, including rate limit counters
const ACME = hostOf("acme");
const NOVA = hostOf("nova");

const user = { email: "user@example.com", password: "correct-password-123", name: "Test User" };
const credentials = { email: user.email, password: user.password };

/** Registers a user and gives them ADMIN over the whole Acme tree (Acme + Nova) */
async function seedTenants() {
  const acme = await createOrg({ type: "AGENCY", name: "Acme", slug: "acme" });
  await createOrg({ type: "SUBAGENCY", name: "Nova", slug: "nova", parentId: acme.id, isWhiteLabel: true });
  const registered = await registerUser(user.email, user.password, user.name);
  await assignMembership(registered.id, acme.id, "ADMIN", "SUBTREE");
  return registered;
}

/** login on the auth host -> follow the handoff URL; the code can be redeemed on another host */
async function signInAt(callbackHost = ACME) {
  const url = await startLogin(credentials);
  expect(url.hostname).toBe(ACME);
  return followHandoff(url, callbackHost);
}

describe("registration and login", () => {
  it("registers a user without starting a session", async () => {
    const res = await post("/auth/register").send(user).expect(201);
    expect(res.body.response).toMatchObject({ email: user.email });
    expect(setCookies(res)).toHaveLength(0);
  });

  it("rejects a duplicate email with 409", async () => {
    await post("/auth/register").send(user).expect(201);
    await post("/auth/register").send(user).expect(409);
  });

  it("gives the same 401 for a wrong password and an unknown user", async () => {
    await seedTenants();

    const wrongPassword = await post("/auth/login").send({ email: user.email, password: "wrong-password-123" }).expect(401);
    const unknownUser = await post("/auth/login").send({ email: "nobody@example.com", password: user.password }).expect(401);

    expect(wrongPassword.body.context.message).toBe(unknownUser.body.context.message);
  });

  it("refuses login for a user who belongs to no organization", async () => {
    await registerUser(user.email, user.password, user.name);
    await post("/auth/login").send(credentials).expect(403);
  });

  it("refuses login on a tenant host", async () => {
    await seedTenants();
    await post("/auth/login", ACME).send(credentials).expect(404);
  });
});

describe("login handoff", () => {
  beforeEach(async () => {
    await seedTenants();
  });

  it("walks login -> callback -> /me on the right tenant", async () => {
    const callback = await signInAt().then((res) => {
      expect(res.status).toBe(200);
      return res;
    });

    const me = await get("/auth/me", ACME).set("Cookie", cookieHeader(callback)).expect(200);
    expect(me.body.response).toMatchObject({ email: user.email, role: "USER", orgRole: "ADMIN" });
  });

  it("rejects a valid token used on a different tenant", async () => {
    const callback = await signInAt();
    await get("/auth/me", NOVA).set("Cookie", cookieHeader(callback)).expect(401);
  });

  it("rejects /me without a cookie", async () => {
    await get("/auth/me", ACME).expect(401);
  });

  it("rejects a replayed handoff code", async () => {
    const url = await startLogin(credentials);

    await followHandoff(url, ACME).expect(200);
    await followHandoff(url, ACME).expect(401);
  });

  it("rejects a code redeemed on a host it was not minted for", async () => {
    await signInAt(NOVA).then((res) => expect(res.status).toBe(401));
  });

  it("lets login land directly on a chosen organization", async () => {
    const novaId = (await prisma.organization.findUniqueOrThrow({ where: { slug: "nova" } })).id;

    const res = await post("/auth/login").send({ ...credentials, orgId: novaId }).expect(200);

    expect(new URL(res.body.response.redirectTo).hostname).toBe(NOVA);
  });

  it("still lands on the default organization when no orgId is sent", async () => {
    const res = await post("/auth/login").send(credentials).expect(200);
    expect(new URL(res.body.response.redirectTo).hostname).toBe(ACME);
  });

  it("refuses an orgId the user has no access to, with 404", async () => {
    const globex = await createOrg({ type: "AGENCY", name: "Globex", slug: "globex" });

    await post("/auth/login").send({ ...credentials, orgId: globex.id }).expect(404);
  });

  it("refuses an unknown orgId with 404 and a malformed one with 400", async () => {
    await post("/auth/login").send({ ...credentials, orgId: "123e4567-e89b-42d3-a456-426614174000" }).expect(404);
    await post("/auth/login").send({ ...credentials, orgId: "not-a-uuid" }).expect(400);
  });

  it("checks the password before looking at the orgId", async () => {
    const novaId = (await prisma.organization.findUniqueOrThrow({ where: { slug: "nova" } })).id;

    await post("/auth/login").send({ email: user.email, password: "wrong-password-123", orgId: novaId }).expect(401);
  });

  it("rejects a callback on the auth host", async () => {
    await get("/auth/callback?code=" + "x".repeat(43), AUTH).expect(401);
  });
});

describe("refresh token reuse detection", () => {
  beforeEach(async () => {
    await seedTenants();
  });

  it("revokes the whole family when a used token is replayed", async () => {
    const original = refreshCookie(await signInAt());

    const rotation = await post("/auth/refresh", ACME).set("Cookie", original).expect(200);
    const rotated = refreshCookie(rotation);
    expect(rotated).not.toBe(original);

    // The attack: the already-used token comes back
    await post("/auth/refresh", ACME).set("Cookie", original).expect(401);

    // The newest token must be dead too
    await post("/auth/refresh", ACME).set("Cookie", rotated).expect(401);
  });

  it("refuses to refresh once the membership has been removed", async () => {
    const original = refreshCookie(await signInAt());

    await prisma.membership.deleteMany();

    await post("/auth/refresh", ACME).set("Cookie", original).expect(401);
  });

  it("refuses a refresh cookie presented to a different tenant", async () => {
    const original = refreshCookie(await signInAt());
    await post("/auth/refresh", NOVA).set("Cookie", original).expect(401);
  });
});

describe("logout everywhere", () => {
  beforeEach(async () => {
    await seedTenants();
  });

  it("kills the access and refresh tokens of every session", async () => {
    // Two sessions, as if from two devices
    const laptop = await signInAt();
    const phone = await signInAt();
    await get("/auth/me", ACME).set("Cookie", cookieHeader(phone)).expect(200);

    await post("/auth/logout-all", ACME).set("Cookie", cookieHeader(laptop)).expect(204);

    // Access tokens: both are rejected, including the session that did not call logout-all
    await get("/auth/me", ACME).set("Cookie", cookieHeader(laptop)).expect(401);
    await get("/auth/me", ACME).set("Cookie", cookieHeader(phone)).expect(401);

    // Refresh tokens: neither can mint a new access token
    await post("/auth/refresh", ACME).set("Cookie", refreshCookie(laptop)).expect(401);
    await post("/auth/refresh", ACME).set("Cookie", refreshCookie(phone)).expect(401);
  });

  it("still allows logging in again afterwards", async () => {
    const before = await signInAt();
    await post("/auth/logout-all", ACME).set("Cookie", cookieHeader(before)).expect(204);

    const after = await signInAt();

    await get("/auth/me", ACME).set("Cookie", cookieHeader(after)).expect(200);
  });

  it("requires authentication", async () => {
    await post("/auth/logout-all", ACME).expect(401);
  });
});

describe("request protection", () => {
  it("rejects a login without an Origin header with 403", async () => {
    await request(app).post("/auth/login").set("Host", AUTH).send(credentials).expect(403);
  });

  it("rejects a login whose Origin is a different host with 403", async () => {
    await request(app)
      .post("/auth/login")
      .set("Host", AUTH)
      .set("Origin", "http://evil.example")
      .send(credentials)
      .expect(403);
  });

  it("returns 404 for an unknown tenant host", async () => {
    await get("/auth/me", `ghost.${env.APP_APEX}`).expect(404);
  });

  it("returns 429 once the login rate limit is exceeded", async () => {
    const attempt = () => post("/auth/login").send(credentials);

    // strictAuthLimiter allows 10 requests per window
    for (let i = 0; i < 10; i++) {
      await attempt().expect(401);
    }

    await attempt().expect(429);
  });
});
