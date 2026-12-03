import bcrypt from "bcryptjs";
import type { DB } from "./db.js";
import { computeSplits, type SplitType } from "./domain/splits.js";

/** Demo data so the app isn't empty on first run. Only runs against an empty database. */
export function seedDemo(db: DB) {
  const count = db.prepare("SELECT count(*) FROM users").pluck().get() as number;
  if (count > 0) return false;

  const hash = bcrypt.hashSync("demo-password", 10);
  const people = ["Asha Rao", "Ravi Kumar", "Meera Iyer", "Kabir Shah"];
  const ids = people.map((name) => {
    const email = name.split(" ")[0]!.toLowerCase() + "@demo.splitledger.app";
    return Number(db.prepare("INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)").run(name, email, hash).lastInsertRowid);
  });
  const [asha, ravi, meera, kabir] = ids as [number, number, number, number];

  const group = (name: string, currency: string, members: number[]) => {
    const gid = Number(db.prepare("INSERT INTO groups (name, currency, created_by) VALUES (?, ?, ?)").run(name, currency, members[0]).lastInsertRowid);
    for (const m of members) db.prepare("INSERT INTO group_members (group_id, user_id) VALUES (?, ?)").run(gid, m);
    db.prepare("INSERT INTO activity (group_id, actor_id, kind, payload) VALUES (?, ?, 'group_created', ?)").run(gid, members[0], JSON.stringify({ name }));
    return gid;
  };

  const expense = (gid: number, d: string, desc: string, cat: string, amount: number, paidBy: number,
    type: SplitType, parts: { userId: number; value?: number }[]) => {
    const splits = computeSplits(amount, type, parts);
    const eid = Number(db.prepare(`
      INSERT INTO expenses (group_id, description, category, amount, paid_by, split_type, spent_on, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(gid, desc, cat, amount, paidBy, type, d, paidBy).lastInsertRowid);
    for (const p of parts) {
      db.prepare("INSERT INTO expense_splits (expense_id, user_id, amount, input) VALUES (?, ?, ?, ?)").run(eid, p.userId, splits.get(p.userId), p.value ?? null);
    }
    db.prepare("INSERT INTO activity (group_id, actor_id, kind, payload) VALUES (?, ?, 'expense_added', ?)")
      .run(gid, paidBy, JSON.stringify({ expenseId: eid, description: desc, amount }));
  };

  db.transaction(() => {
    const all = ids.map((userId) => ({ userId }));
    const goa = group("Goa trip", "INR", ids);
    expense(goa, "2026-11-20", "Flights BLR → GOI", "travel", 2398000, asha, "equal", all);
    expense(goa, "2026-11-21", "Villa (3 nights)", "rent", 1890000, ravi, "shares",
      [{ userId: asha, value: 3 }, { userId: ravi, value: 3 }, { userId: meera, value: 3 }, { userId: kabir, value: 2 }]);
    expense(goa, "2026-11-21", "Dinner at Thalassa", "food", 642050, meera, "equal", all);
    expense(goa, "2026-11-22", "Scooter rentals", "travel", 240000, kabir, "equal", all);
    expense(goa, "2026-11-22", "Parasailing", "entertainment", 600000, asha, "exact",
      [{ userId: asha, value: 200000 }, { userId: ravi, value: 200000 }, { userId: meera, value: 200000 }]);
    expense(goa, "2026-11-23", "Groceries + drinks", "groceries", 318075, ravi, "percent",
      [{ userId: asha, value: 25 }, { userId: ravi, value: 35 }, { userId: meera, value: 20 }, { userId: kabir, value: 20 }]);

    const flat = group("Flat 4B", "INR", [asha, meera]);
    expense(flat, "2026-11-01", "November rent", "rent", 4200000, meera, "equal", [{ userId: asha }, { userId: meera }]);
    expense(flat, "2026-11-05", "Electricity", "utilities", 287640, asha, "equal", [{ userId: asha }, { userId: meera }]);
    expense(flat, "2026-11-09", "Wi-Fi", "utilities", 99900, asha, "equal", [{ userId: asha }, { userId: meera }]);
  })();
  return true;
}
