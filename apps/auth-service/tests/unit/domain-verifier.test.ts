import { describe, expect, it, vi } from "vitest";
import { hasVerificationRecord, txtRecordName, txtRecordValue } from "../../src/utils/domain-verifier";

const answers = (value: string[][] | Error) => vi.fn(async (_name: string) => { if (value instanceof Error) throw value; return value; });

describe("domain verification record", () => {
  it("builds the record name and value the owner must publish", () => {
    expect(txtRecordName("shop.example.com")).toBe("_authapp-verify.shop.example.com");
    expect(txtRecordValue("abc")).toBe("authapp-verify=abc");
  });

  it("accepts a matching record", async () => {
    const dns = answers([["other"], ["authapp-verify=tok"]]);
    expect(await hasVerificationRecord("shop.example.com", "tok", dns)).toBe(true);
    expect(dns).toHaveBeenCalledWith("_authapp-verify.shop.example.com");
  });

  it("joins a TXT value that arrived in chunks", async () => {
    expect(await hasVerificationRecord("shop.example.com", "tok", answers([["authapp-verify=", "tok"]]))).toBe(true);
  });

  it("rejects a different token and a missing record", async () => {
    expect(await hasVerificationRecord("shop.example.com", "tok", answers([["authapp-verify=other"]]))).toBe(false);
    expect(await hasVerificationRecord("shop.example.com", "tok", answers(Object.assign(new Error("nx"), { code: "ENOTFOUND" })))).toBe(false);
  });

  it("skips DNS for .test hosts outside production only", async () => {
    const dns = answers([]);
    expect(await hasVerificationRecord("shop.example.test", "tok", dns)).toBe(true);
    expect(dns).not.toHaveBeenCalled();
  });
});
