import bcrypt from "bcryptjs";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { HttpError } from "./errors.js";

const TOKEN_TTL = "7d";

function secret(): string {
  const s = process.env.JWT_SECRET;
  if (!s) throw new Error("JWT_SECRET is not set");
  return s;
}

export interface AuthUser {
  id: number;
  email: string;
  name: string;
}

declare module "express-serve-static-core" {
  interface Request {
    user?: AuthUser;
  }
}

export const hashPassword = (pw: string) => bcrypt.hash(pw, 10);
export const verifyPassword = (pw: string, hash: string) => bcrypt.compare(pw, hash);

export function signToken(u: AuthUser): string {
  return jwt.sign({ sub: String(u.id), email: u.email, name: u.name }, secret(), { expiresIn: TOKEN_TTL });
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization ?? "";
  const [scheme, token] = header.split(" ");
  if (scheme !== "Bearer" || !token) return next(new HttpError(401, "missing bearer token"));
  try {
    const p = jwt.verify(token, secret()) as jwt.JwtPayload;
    req.user = { id: Number(p.sub), email: String(p.email), name: String(p.name) };
    next();
  } catch {
    next(new HttpError(401, "invalid or expired token"));
  }
}
