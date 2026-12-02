import { Router } from "express";
import type { DB } from "../db.js";
import { assertMember, groupIdOf } from "../service.js";

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  // quote if needed, and neutralise spreadsheet formula injection
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function exportRoutes(db: DB) {
  const r = Router({ mergeParams: true });
  r.get("/expenses.csv", (req, res) => {
    const gid = groupIdOf(req);
    assertMember(db, gid, req.user!.id);
    const rows = db.prepare(`
      SELECT e.spent_on, e.description, e.category, e.amount, p.name AS paid_by, e.split_type,
             group_concat(u.name || ':' || s.amount, '; ') AS shares
      FROM expenses e
      JOIN users p ON p.id = e.paid_by
      JOIN expense_splits s ON s.expense_id = e.id
      JOIN users u ON u.id = s.user_id
      WHERE e.group_id = ? AND e.deleted_at IS NULL
      GROUP BY e.id ORDER BY e.spent_on, e.id
    `).all(gid) as Record<string, unknown>[];
    const header = ["date", "description", "category", "amount_minor", "paid_by", "split_type", "shares_minor"];
    const lines = [header.join(","), ...rows.map((r) => Object.values(r).map(csvCell).join(","))];
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="group-${gid}-expenses.csv"`);
    res.send(lines.join("\n") + "\n");
  });
  return r;
}
