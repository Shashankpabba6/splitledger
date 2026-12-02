import { Router } from "express";
import type { DB } from "../db.js";
import { computeSplits, SplitError } from "../domain/splits.js";
import { badRequest, notFound } from "../errors.js";
import { assertMember, groupIdOf, logActivity, requireInGroup } from "../service.js";
import { expenseSchema, pageSchema } from "../validation.js";

type ExpenseInput = ReturnType<typeof expenseSchema.parse>;

interface ExpenseRow {
  id: number;
  description: string;
  category: string;
  amount: number;
  paidBy: number;
  splitType: string;
  spentOn: string;
  createdAt: string;
  updatedAt: string | null;
}

export function expenseRoutes(db: DB) {
  const r = Router({ mergeParams: true });

  const splitsFor = (input: ExpenseInput) => {
    try {
      return computeSplits(input.amount, input.splitType, input.participants);
    } catch (e) {
      if (e instanceof SplitError) throw badRequest(e.message);
      throw e;
    }
  };

  const insertSplits = (expenseId: number, input: ExpenseInput, splits: Map<number, number>) => {
    const stmt = db.prepare("INSERT INTO expense_splits (expense_id, user_id, amount, input) VALUES (?, ?, ?, ?)");
    for (const p of input.participants) stmt.run(expenseId, p.userId, splits.get(p.userId)!, p.value ?? null);
  };

  const load = (gid: number, ids: number[]) => {
    if (!ids.length) return [];
    const ph = ids.map(() => "?").join(",");
    const exps = db.prepare(`
      SELECT id, description, category, amount, paid_by AS paidBy, split_type AS splitType,
             spent_on AS spentOn, created_at AS createdAt, updated_at AS updatedAt
      FROM expenses WHERE group_id = ? AND id IN (${ph}) AND deleted_at IS NULL
      ORDER BY spent_on DESC, id DESC
    `).all(gid, ...ids) as ExpenseRow[];
    const splits = db.prepare(`
      SELECT expense_id AS expenseId, user_id AS userId, amount, input FROM expense_splits WHERE expense_id IN (${ph})
    `).all(...ids) as { expenseId: number; userId: number; amount: number; input: number | null }[];
    return exps.map((e) => ({
      ...e,
      splits: splits.filter((s) => s.expenseId === e.id).map(({ expenseId: _, ...s }) => s),
    }));
  };

  r.get("/", (req, res) => {
    const gid = groupIdOf(req);
    assertMember(db, gid, req.user!.id);
    const { limit, before } = pageSchema.parse(req.query);
    const ids = db.prepare(`
      SELECT id FROM expenses
      WHERE group_id = ? AND deleted_at IS NULL ${before ? "AND id < ?" : ""}
      ORDER BY id DESC LIMIT ?
    `).pluck().all(...(before ? [gid, before, limit + 1] : [gid, limit + 1])) as number[];
    const hasMore = ids.length > limit;
    const page = ids.slice(0, limit);
    res.json({ expenses: load(gid, page), nextCursor: hasMore ? page[page.length - 1] : null });
  });

  r.post("/", (req, res) => {
    const gid = groupIdOf(req);
    const uid = req.user!.id;
    assertMember(db, gid, uid);
    const input = expenseSchema.parse(req.body);
    requireInGroup(db, gid, [input.paidBy, ...input.participants.map((p) => p.userId)]);
    const splits = splitsFor(input);
    const spentOn = input.spentOn ?? new Date().toISOString().slice(0, 10);

    const id = db.transaction(() => {
      const info = db.prepare(`
        INSERT INTO expenses (group_id, description, category, amount, paid_by, split_type, spent_on, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(gid, input.description, input.category, input.amount, input.paidBy, input.splitType, spentOn, uid);
      const eid = Number(info.lastInsertRowid);
      insertSplits(eid, input, splits);
      logActivity(db, gid, uid, "expense_added", { expenseId: eid, description: input.description, amount: input.amount });
      return eid;
    })();
    res.status(201).json({ expense: load(gid, [id])[0] });
  });

  r.put("/:expenseId", (req, res) => {
    const gid = groupIdOf(req);
    const eid = Number(req.params.expenseId);
    const uid = req.user!.id;
    assertMember(db, gid, uid);
    const exists = db.prepare("SELECT 1 FROM expenses WHERE id = ? AND group_id = ? AND deleted_at IS NULL").get(eid, gid);
    if (!exists) throw notFound("expense");
    const input = expenseSchema.parse(req.body);
    requireInGroup(db, gid, [input.paidBy, ...input.participants.map((p) => p.userId)]);
    const splits = splitsFor(input);

    db.transaction(() => {
      db.prepare(`
        UPDATE expenses SET description = ?, category = ?, amount = ?, paid_by = ?, split_type = ?,
               spent_on = coalesce(?, spent_on), updated_at = datetime('now')
        WHERE id = ?
      `).run(input.description, input.category, input.amount, input.paidBy, input.splitType, input.spentOn ?? null, eid);
      db.prepare("DELETE FROM expense_splits WHERE expense_id = ?").run(eid);
      insertSplits(eid, input, splits);
      logActivity(db, gid, uid, "expense_updated", { expenseId: eid, description: input.description, amount: input.amount });
    })();
    res.json({ expense: load(gid, [eid])[0] });
  });

  r.delete("/:expenseId", (req, res) => {
    const gid = groupIdOf(req);
    const eid = Number(req.params.expenseId);
    assertMember(db, gid, req.user!.id);
    const row = db.prepare("SELECT description, amount FROM expenses WHERE id = ? AND group_id = ? AND deleted_at IS NULL")
      .get(eid, gid) as { description: string; amount: number } | undefined;
    if (!row) throw notFound("expense");
    // soft delete keeps the history auditable
    db.prepare("UPDATE expenses SET deleted_at = datetime('now') WHERE id = ?").run(eid);
    logActivity(db, gid, req.user!.id, "expense_deleted", { expenseId: eid, ...row });
    res.status(204).end();
  });

  return r;
}
