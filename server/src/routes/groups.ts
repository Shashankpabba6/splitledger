import { Router } from "express";
import type { DB } from "../db.js";
import { HttpError, notFound } from "../errors.js";
import { assertMember, groupBalances, groupIdOf, logActivity, members } from "../service.js";
import { addMemberSchema, createGroupSchema } from "../validation.js";

export function groupRoutes(db: DB) {
  const r = Router();

  r.get("/", (req, res) => {
    const groups = db.prepare(`
      SELECT g.id, g.name, g.currency, g.created_at AS createdAt,
             (SELECT count(*) FROM group_members m WHERE m.group_id = g.id) AS memberCount
      FROM groups g JOIN group_members gm ON gm.group_id = g.id
      WHERE gm.user_id = ?
      ORDER BY g.created_at DESC, g.id DESC
    `).all(req.user!.id) as { id: number }[];
    const withBalance = groups.map((g) => ({ ...g, myBalance: groupBalances(db, g.id).net.get(req.user!.id) ?? 0 }));
    res.json({ groups: withBalance });
  });

  r.post("/", (req, res) => {
    const body = createGroupSchema.parse(req.body);
    const uid = req.user!.id;
    const id = db.transaction(() => {
      const info = db.prepare("INSERT INTO groups (name, currency, created_by) VALUES (?, ?, ?)")
        .run(body.name, body.currency, uid);
      const gid = Number(info.lastInsertRowid);
      db.prepare("INSERT INTO group_members (group_id, user_id) VALUES (?, ?)").run(gid, uid);
      logActivity(db, gid, uid, "group_created", { name: body.name });
      return gid;
    })();
    res.status(201).json({ group: { id, ...body } });
  });

  r.get("/:groupId", (req, res) => {
    const gid = groupIdOf(req);
    assertMember(db, gid, req.user!.id);
    const group = db.prepare("SELECT id, name, currency, created_by AS createdBy, created_at AS createdAt FROM groups WHERE id = ?").get(gid);
    const { net, transfers } = groupBalances(db, gid);
    const totals = db.prepare(`
      SELECT coalesce(sum(amount), 0) AS totalSpent, count(*) AS expenseCount
      FROM expenses WHERE group_id = ? AND deleted_at IS NULL
    `).get(gid);
    res.json({
      group,
      members: members(db, gid).map((m) => ({ ...m, balance: net.get(m.id) ?? 0 })),
      settleUp: transfers,
      totals,
    });
  });

  r.post("/:groupId/members", (req, res) => {
    const gid = groupIdOf(req);
    assertMember(db, gid, req.user!.id);
    const { email } = addMemberSchema.parse(req.body);
    const user = db.prepare("SELECT id, name, email FROM users WHERE email = ?").get(email) as
      | { id: number; name: string; email: string } | undefined;
    if (!user) throw new HttpError(404, "no user with that email - ask them to sign up first");
    const info = db.prepare("INSERT OR IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)").run(gid, user.id);
    if (info.changes === 0) throw new HttpError(409, "already a member");
    logActivity(db, gid, req.user!.id, "member_added", { userId: user.id, name: user.name });
    res.status(201).json({ member: user });
  });

  r.delete("/:groupId/members/:userId", (req, res) => {
    const gid = groupIdOf(req);
    const uid = Number(req.params.userId);
    assertMember(db, gid, req.user!.id);
    const m = db.prepare("SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?").get(gid, uid);
    if (!m) throw notFound("member");
    const bal = groupBalances(db, gid).net.get(uid) ?? 0;
    if (bal !== 0) throw new HttpError(409, "member still has an outstanding balance - settle up first");
    db.prepare("DELETE FROM group_members WHERE group_id = ? AND user_id = ?").run(gid, uid);
    logActivity(db, gid, req.user!.id, "member_removed", { userId: uid });
    res.status(204).end();
  });

  r.get("/:groupId/activity", (req, res) => {
    const gid = groupIdOf(req);
    assertMember(db, gid, req.user!.id);
    const rows = db.prepare(`
      SELECT a.id, a.kind, a.payload, a.created_at AS createdAt, u.id AS actorId, u.name AS actorName
      FROM activity a JOIN users u ON u.id = a.actor_id
      WHERE a.group_id = ? ORDER BY a.id DESC LIMIT 50
    `).all(gid) as { payload: string }[];
    res.json({ activity: rows.map((r) => ({ ...r, payload: JSON.parse(r.payload) })) });
  });

  return r;
}
