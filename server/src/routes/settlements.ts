import { Router } from "express";
import type { DB } from "../db.js";
import { assertMember, groupIdOf, logActivity, requireInGroup } from "../service.js";
import { settlementSchema } from "../validation.js";

export function settlementRoutes(db: DB) {
  const r = Router({ mergeParams: true });

  r.get("/", (req, res) => {
    const gid = groupIdOf(req);
    assertMember(db, gid, req.user!.id);
    const rows = db.prepare(`
      SELECT id, from_user AS fromUserId, to_user AS toUserId, amount, note, created_at AS createdAt
      FROM settlements WHERE group_id = ? ORDER BY id DESC
    `).all(gid);
    res.json({ settlements: rows });
  });

  r.post("/", (req, res) => {
    const gid = groupIdOf(req);
    const uid = req.user!.id;
    assertMember(db, gid, uid);
    const s = settlementSchema.parse(req.body);
    requireInGroup(db, gid, [s.fromUserId, s.toUserId]);
    const id = db.transaction(() => {
      const info = db.prepare(`
        INSERT INTO settlements (group_id, from_user, to_user, amount, note, created_by) VALUES (?, ?, ?, ?, ?, ?)
      `).run(gid, s.fromUserId, s.toUserId, s.amount, s.note ?? null, uid);
      logActivity(db, gid, uid, "settlement", { from: s.fromUserId, to: s.toUserId, amount: s.amount });
      return Number(info.lastInsertRowid);
    })();
    res.status(201).json({ settlement: { id, ...s } });
  });

  return r;
}
