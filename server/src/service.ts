import type { DB } from "./db.js";
import { netBalances, simplifyDebts } from "./domain/balances.js";
import { forbidden, notFound } from "./errors.js";

export interface Member {
  id: number;
  name: string;
  email: string;
}

export function assertMember(db: DB, groupId: number, userId: number) {
  const g = db.prepare("SELECT id FROM groups WHERE id = ?").get(groupId);
  if (!g) throw notFound("group");
  const m = db.prepare("SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?").get(groupId, userId);
  // don't reveal whether the group exists to non-members
  if (!m) throw notFound("group");
}

export function members(db: DB, groupId: number): Member[] {
  return db.prepare(`
    SELECT u.id, u.name, u.email FROM group_members gm JOIN users u ON u.id = gm.user_id
    WHERE gm.group_id = ? ORDER BY u.name COLLATE NOCASE
  `).all(groupId) as Member[];
}

export function groupBalances(db: DB, groupId: number) {
  const memberIds = members(db, groupId).map((m) => m.id);
  const rows = db.prepare(`
    SELECT e.id, e.paid_by AS paidBy, e.amount, s.user_id AS userId, s.amount AS share
    FROM expenses e JOIN expense_splits s ON s.expense_id = e.id
    WHERE e.group_id = ? AND e.deleted_at IS NULL
  `).all(groupId) as { id: number; paidBy: number; amount: number; userId: number; share: number }[];

  const byExpense = new Map<number, { paidBy: number; amount: number; splits: { userId: number; amount: number }[] }>();
  for (const r of rows) {
    if (!byExpense.has(r.id)) byExpense.set(r.id, { paidBy: r.paidBy, amount: r.amount, splits: [] });
    byExpense.get(r.id)!.splits.push({ userId: r.userId, amount: r.share });
  }
  const settlements = db.prepare(
    "SELECT from_user AS \"from\", to_user AS \"to\", amount FROM settlements WHERE group_id = ?",
  ).all(groupId) as { from: number; to: number; amount: number }[];

  const net = netBalances(memberIds, [...byExpense.values()], settlements);
  return { net, transfers: simplifyDebts(net) };
}

export function logActivity(db: DB, groupId: number, actorId: number, kind: string, payload: object) {
  db.prepare("INSERT INTO activity (group_id, actor_id, kind, payload) VALUES (?, ?, ?, ?)")
    .run(groupId, actorId, kind, JSON.stringify(payload));
}

export function requireInGroup(db: DB, groupId: number, userIds: number[]) {
  const ids = new Set(members(db, groupId).map((m) => m.id));
  const missing = userIds.filter((u) => !ids.has(u));
  if (missing.length) throw forbidden(`users ${missing.join(", ")} are not members of this group`);
}

/** Parse :groupId from a (possibly merged-params) route; anything that isn't a positive int is a 404. */
export function groupIdOf(req: { params: unknown }): number {
  const raw = (req.params as Record<string, string | undefined>).groupId;
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw notFound("group");
  return id;
}
