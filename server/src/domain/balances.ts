/**
 * Net balance per member: positive = the group owes you, negative = you owe the group.
 *
 *   + what you paid for expenses
 *   - your share of expenses
 *   + settlements you paid to someone
 *   - settlements you received
 */
export interface Transfer {
  from: number;
  to: number;
  amount: number;
}

export function netBalances(
  members: number[],
  expenses: { paidBy: number; amount: number; splits: { userId: number; amount: number }[] }[],
  settlements: { from: number; to: number; amount: number }[],
): Map<number, number> {
  const net = new Map<number, number>(members.map((m) => [m, 0]));
  const add = (u: number, v: number) => net.set(u, (net.get(u) ?? 0) + v);
  for (const e of expenses) {
    add(e.paidBy, e.amount);
    for (const s of e.splits) add(s.userId, -s.amount);
  }
  for (const s of settlements) {
    add(s.from, s.amount);
    add(s.to, -s.amount);
  }
  return net;
}

/**
 * Minimise the number of payments needed to settle up.
 *
 * Greedy: repeatedly let the biggest debtor pay the biggest creditor. Each step clears at
 * least one person, so it needs at most n-1 transfers. Finding the true minimum is NP-hard
 * (it's a subset-sum partitioning problem); greedy is what most apps ship and is optimal
 * or within one transfer of it on typical groups.
 */
export function simplifyDebts(net: Map<number, number>): Transfer[] {
  const total = [...net.values()].reduce((a, b) => a + b, 0);
  if (total !== 0) throw new Error(`balances don't sum to zero (off by ${total})`);

  const creditors = [...net].filter(([, v]) => v > 0).map(([id, v]) => ({ id, v }));
  const debtors = [...net].filter(([, v]) => v < 0).map(([id, v]) => ({ id, v: -v }));
  const byAmount = (a: { id: number; v: number }, b: { id: number; v: number }) => b.v - a.v || a.id - b.id;

  const out: Transfer[] = [];
  while (creditors.length && debtors.length) {
    creditors.sort(byAmount);
    debtors.sort(byAmount);
    const c = creditors[0]!;
    const d = debtors[0]!;
    const amt = Math.min(c.v, d.v);
    out.push({ from: d.id, to: c.id, amount: amt });
    c.v -= amt;
    d.v -= amt;
    if (c.v === 0) creditors.shift();
    if (d.v === 0) debtors.shift();
  }
  return out;
}
