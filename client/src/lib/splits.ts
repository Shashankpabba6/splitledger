// Client-side preview of server/src/domain/splits.ts (same largest-remainder rules) so the
// form can show "you owe ₹333.34" live. The server is the source of truth and re-computes.
import type { SplitType } from "./api";

export function previewSplits(
  amount: number, type: SplitType, parts: { userId: number; value?: number }[],
): { splits: Map<number, number>; error: string | null } {
  const empty = { splits: new Map<number, number>(), error: null };
  if (!amount || amount <= 0 || parts.length === 0) return empty;
  const sorted = [...parts].sort((a, b) => a.userId - b.userId);

  if (type === "exact") {
    const total = sorted.reduce((s, p) => s + (p.value ?? 0), 0);
    return {
      splits: new Map(sorted.map((p) => [p.userId, p.value ?? 0])),
      error: total === amount ? null : `${total > amount ? "over" : "short"} by ${Math.abs(total - amount) / 100}`,
    };
  }
  const weights = sorted.map((p) => (type === "equal" ? 1 : p.value ?? 0));
  const tw = weights.reduce((a, b) => a + b, 0);
  if (type === "percent" && Math.abs(tw - 100) > 1e-6) return { ...empty, error: `percentages add up to ${+tw.toFixed(2)}` };
  if (tw <= 0) return { ...empty, error: "at least one share must be positive" };

  const rows = sorted.map((p, i) => {
    const exact = (amount * weights[i]!) / tw;
    const floor = Math.floor(exact + 1e-9);
    return { userId: p.userId, w: weights[i]!, floor, frac: exact - floor };
  });
  const left = amount - rows.reduce((s, r) => s + r.floor, 0);
  [...rows].filter((r) => r.w > 0).sort((a, b) => b.frac - a.frac || a.userId - b.userId)
    .slice(0, left).forEach((r) => (r.floor += 1));
  return { splits: new Map(rows.map((r) => [r.userId, r.floor])), error: null };
}
