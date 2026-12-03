import { describe, expect, it } from "vitest";
import { openDb } from "../src/db.js";
import { seedDemo } from "../src/seed.js";
import { groupBalances } from "../src/service.js";

describe("demo seed", () => {
  it("creates consistent data once", () => {
    const db = openDb(":memory:");
    expect(seedDemo(db)).toBe(true);
    expect(seedDemo(db)).toBe(false);
    const gids = db.prepare("SELECT id FROM groups").pluck().all() as number[];
    for (const gid of gids) {
      const { net } = groupBalances(db, gid);
      expect([...net.values()].reduce((a, b) => a + b, 0)).toBe(0);
    }
  });
});
