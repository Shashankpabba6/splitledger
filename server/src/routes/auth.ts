import { Router } from "express";
import rateLimit from "express-rate-limit";
import { hashPassword, requireAuth, signToken, verifyPassword } from "../auth.js";
import type { DB } from "../db.js";
import { HttpError } from "../errors.js";
import { loginSchema, registerSchema } from "../validation.js";

export function authRoutes(db: DB) {
  const r = Router();
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: process.env.NODE_ENV === "test" ? 1000 : 20,
    standardHeaders: "draft-7",
    legacyHeaders: false,
  });

  r.post("/register", limiter, async (req, res, next) => {
    try {
      const body = registerSchema.parse(req.body);
      const exists = db.prepare("SELECT 1 FROM users WHERE email = ?").get(body.email);
      if (exists) throw new HttpError(409, "an account with this email already exists");
      const hash = await hashPassword(body.password);
      const info = db.prepare("INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)")
        .run(body.name, body.email, hash);
      const user = { id: Number(info.lastInsertRowid), name: body.name, email: body.email };
      res.status(201).json({ token: signToken(user), user });
    } catch (e) {
      next(e);
    }
  });

  r.post("/login", limiter, async (req, res, next) => {
    try {
      const body = loginSchema.parse(req.body);
      const row = db.prepare("SELECT id, name, email, password_hash FROM users WHERE email = ?").get(body.email) as
        | { id: number; name: string; email: string; password_hash: string }
        | undefined;
      // same message either way so the endpoint can't be used to enumerate accounts
      if (!row || !(await verifyPassword(body.password, row.password_hash))) {
        throw new HttpError(401, "invalid email or password");
      }
      const user = { id: row.id, name: row.name, email: row.email };
      res.json({ token: signToken(user), user });
    } catch (e) {
      next(e);
    }
  });

  r.get("/me", requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  return r;
}
