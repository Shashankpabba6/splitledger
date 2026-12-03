import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import ErrorText from "../components/ErrorText";
import Modal from "../components/Modal";
import { api } from "../lib/api";
import { money } from "../lib/money";

export default function GroupsPage() {
  const qc = useQueryClient();
  const nav = useNavigate();
  const { data, isLoading, error } = useQuery({ queryKey: ["groups"], queryFn: api.groups });
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("INR");

  const create = useMutation({
    mutationFn: () => api.createGroup({ name, currency }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["groups"] });
      nav(`/groups/${r.group.id}`);
    },
  });

  const groups = data?.groups ?? [];
  const owed = groups.reduce((s, g) => s + Math.max(0, g.myBalance), 0);
  const owe = groups.reduce((s, g) => s + Math.max(0, -g.myBalance), 0);
  const multiCurrency = new Set(groups.map((g) => g.currency)).size > 1;

  return (
    <>
      <div className="page-head">
        <h1>Your groups</h1>
        <button className="btn primary" onClick={() => setOpen(true)}>+ New group</button>
      </div>

      {!multiCurrency && groups.length > 0 && (
        <div className="stats">
          <div className="stat"><span className="muted">You are owed</span><b className="pos">{money(owed, groups[0]!.currency)}</b></div>
          <div className="stat"><span className="muted">You owe</span><b className="neg">{money(owe, groups[0]!.currency)}</b></div>
        </div>
      )}

      {isLoading && <p className="muted">Loading…</p>}
      <ErrorText error={error} />
      {!isLoading && groups.length === 0 && (
        <div className="card empty">
          <p>No groups yet. Create one for a trip, a flat, or that one friend who always forgets their wallet.</p>
        </div>
      )}

      <ul className="group-list">
        {groups.map((g) => (
          <li key={g.id}>
            <Link to={`/groups/${g.id}`} className="card group-card">
              <div>
                <div className="group-name">{g.name}</div>
                <div className="muted small">{g.memberCount} member{g.memberCount === 1 ? "" : "s"} · {g.currency}</div>
              </div>
              <Balance value={g.myBalance} currency={g.currency} />
            </Link>
          </li>
        ))}
      </ul>

      {open && (
        <Modal title="New group" onClose={() => setOpen(false)}>
          <form className="form" onSubmit={(e: FormEvent) => { e.preventDefault(); create.mutate(); }}>
            <label>Name<input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Goa trip" required /></label>
            <label>Currency
              <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {["INR", "USD", "EUR", "GBP", "AED", "SGD"].map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
            <ErrorText error={create.error} />
            <button className="btn primary" disabled={create.isPending}>Create</button>
          </form>
        </Modal>
      )}
    </>
  );
}

export function Balance({ value, currency }: { value: number; currency: string }) {
  if (value === 0) return <span className="muted small">settled up</span>;
  return (
    <span className={`balance ${value > 0 ? "pos" : "neg"}`}>
      <span className="small">{value > 0 ? "you are owed" : "you owe"}</span>
      <b>{money(Math.abs(value), currency)}</b>
    </span>
  );
}
