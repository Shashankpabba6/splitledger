/**
 * Turn "₹1000 split three ways" into exact integer amounts that always add up.
 *
 * Everything is in minor units (paise/cents). Fractions are resolved with the
 * largest-remainder method so the parts sum to the total exactly, and ties are broken
 * by user id so the same input always produces the same output.
 */
export type SplitType = "equal" | "exact" | "percent" | "shares";

export interface Participant {
  userId: number;
  value?: number; // exact: minor units, percent: 0-100, shares: weight; ignored for equal
}

export class SplitError extends Error {}

export function computeSplits(amount: number, type: SplitType, participants: Participant[]): Map<number, number> {
  if (!Number.isInteger(amount) || amount <= 0) throw new SplitError("amount must be a positive integer (minor units)");
  if (participants.length === 0) throw new SplitError("at least one participant is required");
  const ids = participants.map((p) => p.userId);
  if (new Set(ids).size !== ids.length) throw new SplitError("duplicate participant");

  const sorted = [...participants].sort((a, b) => a.userId - b.userId);

  switch (type) {
    case "equal":
      return largestRemainder(amount, sorted.map((p) => ({ userId: p.userId, weight: 1 })));

    case "exact": {
      const out = new Map<number, number>();
      let sum = 0;
      for (const p of sorted) {
        const v = p.value;
        if (v === undefined || !Number.isInteger(v) || v < 0) {
          throw new SplitError("exact splits need a non-negative integer amount per participant");
        }
        out.set(p.userId, v);
        sum += v;
      }
      if (sum !== amount) throw new SplitError(`exact splits add up to ${sum}, expected ${amount}`);
      return out;
    }

    case "percent": {
      const total = sorted.reduce((s, p) => s + (p.value ?? NaN), 0);
      if (sorted.some((p) => p.value === undefined || p.value < 0)) throw new SplitError("each percentage must be >= 0");
      if (Math.abs(total - 100) > 1e-6) throw new SplitError(`percentages add up to ${round2(total)}, expected 100`);
      return largestRemainder(amount, sorted.map((p) => ({ userId: p.userId, weight: p.value! })));
    }

    case "shares": {
      if (sorted.some((p) => p.value === undefined || p.value < 0)) throw new SplitError("each share must be >= 0");
      if (sorted.every((p) => p.value === 0)) throw new SplitError("at least one share must be positive");
      return largestRemainder(amount, sorted.map((p) => ({ userId: p.userId, weight: p.value! })));
    }

    default:
      throw new SplitError(`unknown split type: ${type as string}`);
  }
}

function largestRemainder(amount: number, parts: { userId: number; weight: number }[]): Map<number, number> {
  const totalWeight = parts.reduce((s, p) => s + p.weight, 0);
  const rows = parts.map((p) => {
    const exact = (amount * p.weight) / totalWeight;
    const floor = Math.floor(exact + 1e-9); // 1e-9 guards against 33.9999999 style float noise
    return { userId: p.userId, weight: p.weight, floor, frac: exact - floor };
  });
  const left = amount - rows.reduce((s, r) => s + r.floor, 0);
  // hand the leftover cents to the largest fractional parts; zero-weight people never get any
  [...rows]
    .filter((r) => r.weight > 0)
    .sort((a, b) => b.frac - a.frac || a.userId - b.userId)
    .slice(0, left)
    .forEach((r) => (r.floor += 1));
  return new Map(rows.map((r) => [r.userId, r.floor]));
}

const round2 = (x: number) => Math.round(x * 100) / 100;
