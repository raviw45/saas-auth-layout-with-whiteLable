import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../../src/service/password.service";

const password = "correct horse battery staple";

describe("hashPassword", () => {
  // Fails if the salt stops being random, the main defense against rainbow tables
  it("produces a different hash each time for the same input", async () => {
    const first = await hashPassword(password);
    const second = await hashPassword(password);

    expect(first).not.toBe(second);
  });
});

describe("verifyPassword", () => {
  it("returns true for the right password", async () => {
    const hash = await hashPassword(password);

    await expect(verifyPassword(hash, password)).resolves.toBe(true);
  });

  it("returns false for the wrong password", async () => {
    const hash = await hashPassword(password);

    await expect(verifyPassword(hash, "wrong password")).resolves.toBe(false);
  });

  it("returns false, without throwing, for a malformed hash", async () => {
    await expect(verifyPassword("not-a-real-hash", password)).resolves.toBe(false);
  });
});
