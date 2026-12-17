import { describe, expect, it } from "vitest";
import { addInterval } from "../src/period";

const d = (s: string) => new Date(s);
const iso = (x: Date) => x.toISOString();

describe("addInterval", () => {
  it("adds a month and a year", () => {
    expect(iso(addInterval(d("2026-03-15T10:00:00Z"), "MONTH"))).toBe("2026-04-15T10:00:00.000Z");
    expect(iso(addInterval(d("2026-03-15T10:00:00Z"), "YEAR"))).toBe("2027-03-15T10:00:00.000Z");
  });

  it("clamps month ends instead of overflowing into the next month", () => {
    expect(iso(addInterval(d("2026-01-31T00:00:00Z"), "MONTH"))).toBe("2026-02-28T00:00:00.000Z");
    expect(iso(addInterval(d("2028-01-31T00:00:00Z"), "MONTH"))).toBe("2028-02-29T00:00:00.000Z"); // leap year
    expect(iso(addInterval(d("2026-08-31T00:00:00Z"), "MONTH"))).toBe("2026-09-30T00:00:00.000Z");
    expect(iso(addInterval(d("2028-02-29T00:00:00Z"), "YEAR"))).toBe("2029-02-28T00:00:00.000Z");
  });

  it("rolls the year over in December", () => {
    expect(iso(addInterval(d("2026-12-31T23:59:59Z"), "MONTH"))).toBe("2027-01-31T23:59:59.000Z");
    expect(iso(addInterval(d("2026-11-30T00:00:00Z"), "MONTH"))).toBe("2026-12-30T00:00:00.000Z");
  });

  it("does not modify its input", () => {
    const from = d("2026-01-31T00:00:00Z");
    addInterval(from, "MONTH");
    expect(iso(from)).toBe("2026-01-31T00:00:00.000Z");
  });
});
