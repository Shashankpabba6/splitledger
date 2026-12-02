import { z } from "zod";

export const registerSchema = z.object({
  name: z.string().trim().min(1).max(60),
  email: z.string().trim().toLowerCase().email().max(120),
  password: z.string().min(8, "password must be at least 8 characters").max(128),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

export const createGroupSchema = z.object({
  name: z.string().trim().min(1).max(80),
  currency: z.string().trim().toUpperCase().length(3).default("INR"),
});

export const addMemberSchema = z.object({ email: z.string().trim().toLowerCase().email() });

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD");

export const expenseSchema = z.object({
  description: z.string().trim().min(1).max(120),
  category: z.enum(["general", "food", "travel", "rent", "utilities", "groceries", "entertainment", "shopping"])
    .default("general"),
  amount: z.number().int("amount must be in minor units (e.g. paise)").positive().max(1_000_000_000),
  paidBy: z.number().int().positive(),
  splitType: z.enum(["equal", "exact", "percent", "shares"]),
  participants: z.array(z.object({
    userId: z.number().int().positive(),
    value: z.number().nonnegative().optional(),
  })).min(1).max(50),
  spentOn: isoDate.optional(),
});

export const settlementSchema = z.object({
  fromUserId: z.number().int().positive(),
  toUserId: z.number().int().positive(),
  amount: z.number().int().positive(),
  note: z.string().trim().max(120).optional(),
}).refine((s) => s.fromUserId !== s.toUserId, { message: "cannot settle with yourself", path: ["toUserId"] });

export const pageSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  before: z.coerce.number().int().positive().optional(), // keyset pagination on expense id
});
