import { useMemo, useState, type FormEvent } from "react";
import type { Expense, ExpenseInput, Member, SplitType } from "../lib/api";
import { money, parseMoney } from "../lib/money";
import { previewSplits } from "../lib/splits";
import ErrorText from "./ErrorText";

const CATEGORIES = ["general", "food", "travel", "rent", "utilities", "groceries", "entertainment", "shopping"];
const SPLIT_LABEL: Record<SplitType, string> = { equal: "Equally", exact: "Exact amounts", percent: "Percentages", shares: "Shares" };

// toISOString() is UTC, which is "yesterday" for anyone east of Greenwich after midnight
function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

interface Props {
  members: Member[];
  currency: string;
  meId: number;
  initial?: Expense;
  onSubmit: (input: ExpenseInput) => void;
  pending: boolean;
  error: unknown;
}

export default function ExpenseForm({ members, currency, meId, initial, onSubmit, pending, error }: Props) {
  const [description, setDescription] = useState(initial?.description ?? "");
  const [amountText, setAmountText] = useState(initial ? (initial.amount / 100).toFixed(2) : "");
  const [category, setCategory] = useState(initial?.category ?? "general");
  const [paidBy, setPaidBy] = useState(initial?.paidBy ?? meId);
  const [spentOn, setSpentOn] = useState(initial?.spentOn ?? localToday());
  const [splitType, setSplitType] = useState<SplitType>(initial?.splitType ?? "equal");
  const [included, setIncluded] = useState<Set<number>>(
    new Set(initial ? initial.splits.map((s) => s.userId) : members.map((m) => m.id)),
  );
  // raw text per member for exact / percent / shares
  const [values, setValues] = useState<Record<number, string>>(() => {
    if (!initial) return {};
    return Object.fromEntries(initial.splits.map((s) => [
      s.userId, initial.splitType === "exact" ? (s.amount / 100).toFixed(2) : String(s.input ?? ""),
    ]));
  });

  const amount = parseMoney(amountText) ?? 0;
  const participants = members.filter((m) => included.has(m.id)).map((m) => {
    if (splitType === "equal") return { userId: m.id };
    const raw = values[m.id] ?? "";
    const v = splitType === "exact" ? parseMoney(raw) ?? 0 : Number(raw || 0);
    return { userId: m.id, value: v };
  });
  const preview = useMemo(() => previewSplits(amount, splitType, participants),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [amount, splitType, JSON.stringify(participants)]);

  const toggle = (id: number) => {
    const next = new Set(included);
    next.has(id) ? next.delete(id) : next.add(id);
    setIncluded(next);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit({ description, category, amount, paidBy, splitType, participants, spentOn });
  };

  const amountInvalid = amountText !== "" && parseMoney(amountText) === null;
  const canSubmit = description.trim() && amount > 0 && participants.length > 0 && !preview.error && !pending;

  return (
    <form className="form" onSubmit={submit}>
      <label>Description<input autoFocus value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Dinner at Thalassa" required maxLength={120} /></label>
      <div className="row">
        <label>Amount ({currency})
          <input inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} placeholder="0.00" aria-invalid={amountInvalid} required />
        </label>
        <label>Date<input type="date" value={spentOn} onChange={(e) => setSpentOn(e.target.value)} /></label>
      </div>
      <div className="row">
        <label>Paid by
          <select value={paidBy} onChange={(e) => setPaidBy(Number(e.target.value))}>
            {members.map((m) => <option key={m.id} value={m.id}>{m.id === meId ? "You" : m.name}</option>)}
          </select>
        </label>
        <label>Category
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
      </div>

      <div className="seg" role="tablist" aria-label="Split type">
        {(Object.keys(SPLIT_LABEL) as SplitType[]).map((t) => (
          <button type="button" key={t} role="tab" aria-selected={splitType === t}
            className={splitType === t ? "on" : ""} onClick={() => setSplitType(t)}>{SPLIT_LABEL[t]}</button>
        ))}
      </div>

      <ul className="split-list">
        {members.map((m) => {
          const on = included.has(m.id);
          const share = preview.splits.get(m.id);
          return (
            <li key={m.id} className={on ? "" : "off"}>
              <label className="check">
                <input type="checkbox" checked={on} onChange={() => toggle(m.id)} />
                {m.id === meId ? "You" : m.name}
              </label>
              {on && splitType !== "equal" && (
                <input className="split-input" inputMode="decimal" value={values[m.id] ?? ""}
                  onChange={(e) => setValues({ ...values, [m.id]: e.target.value })}
                  placeholder={splitType === "percent" ? "%" : splitType === "shares" ? "shares" : "0.00"}
                  aria-label={`${m.name} ${splitType}`} />
              )}
              <span className="split-amt">{on && share !== undefined ? money(share, currency) : ""}</span>
            </li>
          );
        })}
      </ul>
      {preview.error && <p className="warn small">{preview.error}</p>}
      <ErrorText error={error} />
      <button className="btn primary" disabled={!canSubmit}>{pending ? "Saving…" : initial ? "Save changes" : "Add expense"}</button>
    </form>
  );
}
