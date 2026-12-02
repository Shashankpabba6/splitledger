import { describe, expect, it } from "vitest";
import { netBalances, simplifyDebts } from "../src/domain/balances.js";

describe("netBalances", () => {
  it("credits the payer and debits each share", () => {
    const net = netBalances([1, 2, 3], [
      { paidBy: 1, amount: 900, splits: [{ userId: 1, amount: 300 }, { userId: 2, amount: 300 }, { userId: 3, amount: 300 }] },
    ], []);
    expect(Object.fromEntries(net)).toEqual({ 1: 600, 2: -300, 3: -300 });
  });

  it("settlements move balances towards zero", () => {
    const net = netBalances([1, 2], [
      { paidBy: 1, amount: 1000, splits: [{ userId: 1, amount: 500 }, { userId: 2, amount: 500 }] },
    ], [{ from: 2, to: 1, amount: 500 }]);
    expect(Object.fromEntries(net)).toEqual({ 1: 0, 2: 0 });
  });
});

describe("simplifyDebts", () => {
  const apply = (net: Map<number, number>, transfers: { from: number; to: number; amount: number }[]) => {
    const m = new Map(net);
    for (const t of transfers) {
      m.set(t.from, m.get(t.from)! + t.amount);
      m.set(t.to, m.get(t.to)! - t.amount);
    }
    return m;
  };

  it("collapses a chain A->B->C into a single payment", () => {
    // A owes B 100, B owes C 100  =>  A pays C 100
    const net = new Map([[1, -100], [2, 0], [3, 100]]);
    expect(simplifyDebts(net)).toEqual([{ from: 1, to: 3, amount: 100 }]);
  });

  it("settles everyone with at most n-1 transfers (randomised)", () => {
    let seed = 42;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    for (let trial = 0; trial < 300; trial++) {
      const n = 2 + Math.floor(rnd() * 10);
      const vals = Array.from({ length: n - 1 }, () => Math.floor(rnd() * 20000) - 10000);
      vals.push(-vals.reduce((a, b) => a + b, 0));
      const net = new Map(vals.map((v, i) => [i + 1, v]));
      const t = simplifyDebts(net);
      expect(t.length).toBeLessThanOrEqual(n - 1);
      expect(t.every((x) => x.amount > 0 && x.from !== x.to)).toBe(true);
      expect([...apply(net, t).values()].every((v) => v === 0)).toBe(true);
    }
  });

  it("refuses inconsistent balances", () => {
    expect(() => simplifyDebts(new Map([[1, 10], [2, -9]]))).toThrow(/sum to zero/);
  });
});
