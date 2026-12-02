import { describe, expect, it } from "vitest";
import { computeSplits, SplitError } from "../src/domain/splits.js";

const sum = (m: Map<number, number>) => [...m.values()].reduce((a, b) => a + b, 0);
const p = (...ids: number[]) => ids.map((userId) => ({ userId }));

describe("computeSplits", () => {
  it("splits equally and hands leftover paise to the lowest ids", () => {
    const s = computeSplits(1000, "equal", p(3, 1, 2));
    expect(Object.fromEntries(s)).toEqual({ 1: 334, 2: 333, 3: 333 });
    expect(sum(s)).toBe(1000);
  });

  it("is deterministic regardless of participant order", () => {
    const a = computeSplits(1001, "equal", p(1, 2, 3, 4, 5, 6, 7));
    const b = computeSplits(1001, "equal", p(7, 6, 5, 4, 3, 2, 1));
    expect([...a].sort()).toEqual([...b].sort());
  });

  it("always sums exactly, for lots of awkward amounts", () => {
    for (let amount = 1; amount < 5000; amount += 37) {
      for (let n = 1; n <= 9; n++) {
        const ids = Array.from({ length: n }, (_, i) => i + 1);
        expect(sum(computeSplits(amount, "equal", p(...ids)))).toBe(amount);
        const shares = ids.map((userId) => ({ userId, value: (userId % 3) + 1 }));
        expect(sum(computeSplits(amount, "shares", shares))).toBe(amount);
      }
    }
  });

  it("handles percentages with largest remainder", () => {
    const s = computeSplits(10000, "percent", [
      { userId: 1, value: 33.33 },
      { userId: 2, value: 33.33 },
      { userId: 3, value: 33.34 },
    ]);
    expect(Object.fromEntries(s)).toEqual({ 1: 3333, 2: 3333, 3: 3334 });
  });

  it("rejects percentages that don't add to 100", () => {
    expect(() => computeSplits(100, "percent", [{ userId: 1, value: 50 }, { userId: 2, value: 40 }])).toThrow(/expected 100/);
  });

  it("splits by shares (2 nights vs 3 nights)", () => {
    const s = computeSplits(5000, "shares", [{ userId: 1, value: 2 }, { userId: 2, value: 3 }]);
    expect(Object.fromEntries(s)).toEqual({ 1: 2000, 2: 3000 });
  });

  it("never gives money to a zero share", () => {
    const s = computeSplits(101, "shares", [{ userId: 1, value: 0 }, { userId: 2, value: 1 }, { userId: 3, value: 1 }]);
    expect(s.get(1)).toBe(0);
    expect(sum(s)).toBe(101);
  });

  it("validates exact splits", () => {
    expect(Object.fromEntries(computeSplits(900, "exact", [{ userId: 1, value: 600 }, { userId: 2, value: 300 }])))
      .toEqual({ 1: 600, 2: 300 });
    expect(() => computeSplits(900, "exact", [{ userId: 1, value: 600 }, { userId: 2, value: 200 }])).toThrow(SplitError);
    expect(() => computeSplits(900, "exact", [{ userId: 1, value: 899.5 }, { userId: 2, value: 0.5 }])).toThrow(SplitError);
  });

  it("rejects bad input", () => {
    expect(() => computeSplits(0, "equal", p(1))).toThrow(SplitError);
    expect(() => computeSplits(10.5, "equal", p(1))).toThrow(SplitError);
    expect(() => computeSplits(100, "equal", [])).toThrow(SplitError);
    expect(() => computeSplits(100, "equal", p(1, 1))).toThrow(/duplicate/);
    expect(() => computeSplits(100, "shares", [{ userId: 1, value: 0 }])).toThrow(/positive/);
  });
});
