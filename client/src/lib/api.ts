export interface User { id: number; name: string; email: string }
export interface Member extends User { balance: number }
export interface Transfer { from: number; to: number; amount: number }
export interface GroupSummary { id: number; name: string; currency: string; memberCount: number; myBalance: number }
export interface GroupDetail {
  group: { id: number; name: string; currency: string; createdBy: number };
  members: Member[];
  settleUp: Transfer[];
  totals: { totalSpent: number; expenseCount: number };
}
export type SplitType = "equal" | "exact" | "percent" | "shares";
export interface Expense {
  id: number; description: string; category: string; amount: number; paidBy: number;
  splitType: SplitType; spentOn: string; splits: { userId: number; amount: number; input: number | null }[];
}
export interface Activity {
  id: number; kind: string; payload: Record<string, unknown>; createdAt: string; actorId: number; actorName: string;
}
export interface ExpenseInput {
  description: string; category: string; amount: number; paidBy: number; splitType: SplitType;
  participants: { userId: number; value?: number }[]; spentOn?: string;
}

const TOKEN_KEY = "splitledger.token";

export const tokenStore = {
  get: () => {
    try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
  },
  set: (t: string | null) => {
    try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch { /* private mode */ }
  },
};

export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: { path: string; message: string }[]) {
    super(message);
  }
}

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = tokenStore.get();
  const res = await fetch(`/api${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && token) {
    tokenStore.set(null);
    window.dispatchEvent(new Event("splitledger:logout"));
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? res.statusText, data.details);
  return data as T;
}

export const api = {
  register: (b: { name: string; email: string; password: string }) =>
    req<{ token: string; user: User }>("POST", "/auth/register", b),
  login: (b: { email: string; password: string }) => req<{ token: string; user: User }>("POST", "/auth/login", b),
  me: () => req<{ user: User }>("GET", "/auth/me"),

  groups: () => req<{ groups: GroupSummary[] }>("GET", "/groups"),
  createGroup: (b: { name: string; currency: string }) => req<{ group: { id: number } }>("POST", "/groups", b),
  group: (id: number) => req<GroupDetail>("GET", `/groups/${id}`),
  addMember: (id: number, email: string) => req("POST", `/groups/${id}/members`, { email }),
  activity: (id: number) => req<{ activity: Activity[] }>("GET", `/groups/${id}/activity`),

  expenses: (id: number, before?: number) =>
    req<{ expenses: Expense[]; nextCursor: number | null }>("GET", `/groups/${id}/expenses?limit=20${before ? `&before=${before}` : ""}`),
  addExpense: (id: number, b: ExpenseInput) => req<{ expense: Expense }>("POST", `/groups/${id}/expenses`, b),
  updateExpense: (id: number, eid: number, b: ExpenseInput) =>
    req<{ expense: Expense }>("PUT", `/groups/${id}/expenses/${eid}`, b),
  deleteExpense: (id: number, eid: number) => req<void>("DELETE", `/groups/${id}/expenses/${eid}`),

  settle: (id: number, b: { fromUserId: number; toUserId: number; amount: number; note?: string }) =>
    req("POST", `/groups/${id}/settlements`, b),

  async downloadCsv(id: number, name: string) {
    const res = await fetch(`/api/groups/${id}/export/expenses.csv`, {
      headers: { Authorization: `Bearer ${tokenStore.get()}` },
    });
    if (!res.ok) throw new ApiError(res.status, "export failed");
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement("a"), { href: url, download: `${name}.csv` });
    a.click();
    URL.revokeObjectURL(url);
  },
};
