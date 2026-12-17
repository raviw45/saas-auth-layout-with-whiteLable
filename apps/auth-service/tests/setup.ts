/*
 * ⚠️  DESTRUCTIVE: NEVER RUN TESTS AGAINST A DATABASE YOU CARE ABOUT  ⚠️
 *
 * Before EVERY test this file deletes ALL users (prisma.user.deleteMany) and
 * ALL keys in the current Redis database (redis.flushdb).
 *
 * There is no separate test instance yet: tests use DATABASE_URL and REDIS_URL
 * from .env, so your local dev data is wiped each time they run.
 */
import { afterAll, beforeEach } from "vitest";
import { env } from "../src/config/env";
import { prisma } from "../src/utils/prisma";
import { redis } from "../src/utils/redis";
import { seedCatalog } from "../src/service/catalog.service";

// Safety net: refuse to run against anything that is not on this machine
for (const name of ["DATABASE_URL", "REDIS_URL"] as const) {
  const { hostname } = new URL(env[name]);
  if (!["localhost", "127.0.0.1"].includes(hostname)) {
    throw new Error(`Refusing to run tests: ${name} points to "${hostname}", not a local instance`);
  }
}

beforeEach(async () => {
  // Foreign-key order: children before parents
  await prisma.membership.deleteMany();
  await prisma.domain.deleteMany();
  await prisma.branding.deleteMany();
  await prisma.organization.deleteMany();
  await prisma.user.deleteMany();
  // Catalog wipe (children first), then put the built-in module and templates back
  await prisma.auditEvent.deleteMany();
  await prisma.subscription.deleteMany();
  await prisma.plan.deleteMany();
  await prisma.roleTemplate.deleteMany();
  await prisma.module.deleteMany();
  await seedCatalog();
  await redis.flushdb();
});

afterAll(async () => {
  await prisma.$disconnect();
});
