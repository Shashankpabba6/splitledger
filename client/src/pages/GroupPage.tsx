import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import ErrorText from "../components/ErrorText";
import ExpenseForm from "../components/ExpenseForm";
import Modal from "../components/Modal";
import { api, type Activity, type Expense, type ExpenseInput, type Member, type Transfer } from "../lib/api";
import { useAuth } from "../lib/auth";
import { money } from "../lib/money";
import { Balance } from "./GroupsPage";

const CAT_ICON: Record<string, string> = {
  food: "🍽", travel: "✈", rent: "🏠", utilities: "💡", groceries: "🛒", entertainment: "🎬", shopping: "🛍", general: "•",
};

export default function GroupPage() {
  const gid = Number(useParams().id);
  const { user } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<"expenses" | "activity">("expenses");
  const [editing, setEditing] = useState<Expense | "new" | null>(null);
  const [settling, setSettling] = useState<Transfer | null>(null);
  const [adding, setAdding] = useState(false);

  const detail = useQuery({ queryKey: ["group", gid], queryFn: () => api.group(gid) });
  const expenses = useInfiniteQuery({
    queryKey: ["expenses", gid],
    queryFn: ({ pageParam }) => api.expenses(gid, pageParam),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const activity = useQuery({ queryKey: ["activity", gid], queryFn: () => api.activity(gid), enabled: tab === "activity" });

  const refresh = () => {
    for (const k of [["group", gid], ["expenses", gid], ["activity", gid], ["groups"]]) qc.invalidateQueries({ queryKey: k });
  };

  const save = useMutation({
    mutationFn: (input: ExpenseInput) =>
      editing && editing !== "new" ? api.updateExpense(gid, editing.id, input) : api.addExpense(gid, input),
    onSuccess: () => { setEditing(null); refresh(); },
  });
  const remove = useMutation({ mutationFn: (eid: number) => api.deleteExpense(gid, eid), onSuccess: () => { setEditing(null); refresh(); } });
  const settle = useMutation({
    mutationFn: (t: Transfer) => api.settle(gid, { fromUserId: t.from, toUserId: t.to, amount: t.amount }),
    onSuccess: () => { setSettling(null); refresh(); },
  });

  if (detail.isLoading) return <p className="muted">Loading…</p>;
  if (detail.error || !detail.data) return <><Link to="/">← Groups</Link><ErrorText error={detail.error} /></>;

  const { group, members, settleUp, totals } = detail.data;
  const byId = new Map(members.map((m) => [m.id, m]));
  const nameOf = (id: number) => (id === user!.id ? "You" : byId.get(id)?.name ?? "Former member");
  const me = byId.get(user!.id);
  const allExpenses = expenses.data?.pages.flatMap((p) => p.expenses) ?? [];

  return (
    <>
      <Link to="/" className="muted small">← All groups</Link>
      <div className="page-head">
        <div>
          <h1>{group.name}</h1>
          <p className="muted small">{members.length} members · {totals.expenseCount} expenses · {money(totals.totalSpent, group.currency)} total</p>
        </div>
        <div className="actions">
          <button className="btn ghost" onClick={() => api.downloadCsv(gid, group.name)}>Export CSV</button>
          <button className="btn ghost" onClick={() => setAdding(true)}>+ Member</button>
          <button className="btn primary" onClick={() => setEditing("new")}>+ Expense</button>
        </div>
      </div>

      <div className="layout">
        <section>
          <div className="tabs">
            <button className={tab === "expenses" ? "on" : ""} onClick={() => setTab("expenses")}>Expenses</button>
            <button className={tab === "activity" ? "on" : ""} onClick={() => setTab("activity")}>Activity</button>
          </div>

          {tab === "expenses" && (
            <>
              {allExpenses.length === 0 && !expenses.isLoading && <div className="card empty">No expenses yet. Add the first one.</div>}
              <ul className="expense-list">
                {allExpenses.map((e) => {
                  const mine = e.splits.find((s) => s.userId === user!.id)?.amount ?? 0;
                  const net = (e.paidBy === user!.id ? e.amount : 0) - mine;
                  return (
                    <li key={e.id}>
                      <button className="card expense" onClick={() => setEditing(e)}>
                        <span className="cat" aria-hidden>{CAT_ICON[e.category] ?? "•"}</span>
                        <span className="exp-main">
                          <span className="exp-desc">{e.description}</span>
                          <span className="muted small">{nameOf(e.paidBy)} paid {money(e.amount, group.currency)} · {e.spentOn}</span>
                        </span>
                        <span className={`exp-net small ${net > 0 ? "pos" : net < 0 ? "neg" : "muted"}`}>
                          {net > 0 ? `you lent ${money(net, group.currency)}` : net < 0 ? `you borrowed ${money(-net, group.currency)}` : "not involved"}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {expenses.hasNextPage && (
                <button className="btn ghost wide" onClick={() => expenses.fetchNextPage()} disabled={expenses.isFetchingNextPage}>
                  {expenses.isFetchingNextPage ? "Loading…" : "Load more"}
                </button>
              )}
            </>
          )}

          {tab === "activity" && <ActivityFeed items={activity.data?.activity ?? []} currency={group.currency} nameOf={nameOf} />}
        </section>

        <aside>
          {me && <div className="card"><h3>Your balance</h3><Balance value={me.balance} currency={group.currency} /></div>}

          <div className="card">
            <h3>Settle up</h3>
            {settleUp.length === 0 ? <p className="muted small">Everyone is square. 🎉</p> : (
              <ul className="settle-list">
                {settleUp.map((t) => (
                  <li key={`${t.from}-${t.to}`}>
                    <span><b>{nameOf(t.from)}</b> → <b>{nameOf(t.to)}</b></span>
                    <span>{money(t.amount, group.currency)}</span>
                    <button className="btn tiny" onClick={() => setSettling(t)}>Record</button>
                  </li>
                ))}
              </ul>
            )}
            <p className="muted small">Simplified to the fewest payments.</p>
          </div>

          <div className="card">
            <h3>Members</h3>
            <ul className="member-list">
              {members.map((m: Member) => (
                <li key={m.id}><span>{nameOf(m.id)}</span><MemberBalance m={m} currency={group.currency} /></li>
              ))}
            </ul>
          </div>
        </aside>
      </div>

      {editing && (
        <Modal title={editing === "new" ? "Add expense" : "Edit expense"} onClose={() => { setEditing(null); save.reset(); }}>
          <ExpenseForm members={members} currency={group.currency} meId={user!.id}
            initial={editing === "new" ? undefined : editing} onSubmit={(i) => save.mutate(i)}
            pending={save.isPending} error={save.error} />
          {editing !== "new" && (
            <button className="btn danger wide" onClick={() => confirm("Delete this expense?") && remove.mutate(editing.id)}>
              Delete expense
            </button>
          )}
        </Modal>
      )}

      {settling && (
        <Modal title="Record a payment" onClose={() => setSettling(null)}>
          <p><b>{nameOf(settling.from)}</b> paid <b>{nameOf(settling.to)}</b> {money(settling.amount, group.currency)}?</p>
          <ErrorText error={settle.error} />
          <button className="btn primary wide" onClick={() => settle.mutate(settling)} disabled={settle.isPending}>Confirm payment</button>
        </Modal>
      )}

      {adding && <AddMember gid={gid} onDone={() => { setAdding(false); refresh(); }} />}
    </>
  );
}

function MemberBalance({ m, currency }: { m: Member; currency: string }) {
  if (m.balance === 0) return <span className="muted small">settled</span>;
  return <span className={`small ${m.balance > 0 ? "pos" : "neg"}`}>{m.balance > 0 ? "+" : "−"}{money(Math.abs(m.balance), currency)}</span>;
}

function AddMember({ gid, onDone }: { gid: number; onDone: () => void }) {
  const [email, setEmail] = useState("");
  const add = useMutation({ mutationFn: () => api.addMember(gid, email), onSuccess: onDone });
  return (
    <Modal title="Add a member" onClose={onDone}>
      <form className="form" onSubmit={(e: FormEvent) => { e.preventDefault(); add.mutate(); }}>
        <label>Their email<input type="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <p className="muted small">They need a SplitLedger account first.</p>
        <ErrorText error={add.error} />
        <button className="btn primary" disabled={add.isPending}>Add</button>
      </form>
    </Modal>
  );
}

function ActivityFeed({ items, currency, nameOf }: { items: Activity[]; currency: string; nameOf: (id: number) => string }) {
  const text = (a: Activity) => {
    const p = a.payload as Record<string, never>;
    switch (a.kind) {
      case "group_created": return <>created the group</>;
      case "member_added": return <>added <b>{p.name}</b></>;
      case "member_removed": return <>removed a member</>;
      case "expense_added": return <>added <b>{p.description}</b> ({money(p.amount, currency)})</>;
      case "expense_updated": return <>updated <b>{p.description}</b></>;
      case "expense_deleted": return <>deleted <b>{p.description}</b></>;
      case "settlement": return <>recorded {nameOf(p.from)} paying {nameOf(p.to)} {money(p.amount, currency)}</>;
      default: return <>{a.kind}</>;
    }
  };
  if (!items.length) return <div className="card empty">Nothing yet.</div>;
  return (
    <ul className="activity">
      {items.map((a) => (
        <li key={a.id}>
          <span><b>{a.actorName}</b> {text(a)}</span>
          <time className="muted small">{new Date(a.createdAt + "Z").toLocaleString()}</time>
        </li>
      ))}
    </ul>
  );
}
