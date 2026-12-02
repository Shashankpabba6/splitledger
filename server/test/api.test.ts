import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { openDb } from "../src/db.js";

let app: ReturnType<typeof createApp>;

beforeEach(() => {
  app = createApp(openDb(":memory:"));
});

async function signup(name: string) {
  const res = await request(app).post("/api/auth/register")
    .send({ name, email: `${name.toLowerCase()}@example.com`, password: "correct-horse" });
  expect(res.status).toBe(201);
  return { token: res.body.token as string, id: res.body.user.id as number };
}

const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

async function tripGroup() {
  const asha = await signup("Asha");
  const ravi = await signup("Ravi");
  const meera = await signup("Meera");
  const g = await request(app).post("/api/groups").set(auth(asha.token)).send({ name: "Goa trip", currency: "INR" });
  const gid = g.body.group.id as number;
  for (const email of ["ravi@example.com", "meera@example.com"]) {
    await request(app).post(`/api/groups/${gid}/members`).set(auth(asha.token)).send({ email }).expect(201);
  }
  return { asha, ravi, meera, gid };
}

describe("auth", () => {
  it("registers, logs in, and rejects duplicates / bad passwords", async () => {
    await signup("Asha");
    const dup = await request(app).post("/api/auth/register")
      .send({ name: "Asha 2", email: "ASHA@example.com", password: "whatever123" });
    expect(dup.status).toBe(409);

    const ok = await request(app).post("/api/auth/login").send({ email: "asha@example.com", password: "correct-horse" });
    expect(ok.status).toBe(200);
    const me = await request(app).get("/api/auth/me").set(auth(ok.body.token));
    expect(me.body.user.name).toBe("Asha");

    const bad = await request(app).post("/api/auth/login").send({ email: "asha@example.com", password: "nope-nope" });
    expect(bad.status).toBe(401);
    const unknown = await request(app).post("/api/auth/login").send({ email: "ghost@example.com", password: "nope-nope" });
    expect(unknown.body.error).toBe(bad.body.error); // no account enumeration
  });

  it("validates input", async () => {
    const res = await request(app).post("/api/auth/register").send({ name: "", email: "not-an-email", password: "short" });
    expect(res.status).toBe(400);
    expect(res.body.details.map((d: { path: string }) => d.path).sort()).toEqual(["email", "name", "password"]);
  });

  it("protects routes", async () => {
    expect((await request(app).get("/api/groups")).status).toBe(401);
    expect((await request(app).get("/api/groups").set(auth("garbage"))).status).toBe(401);
  });
});

describe("groups, expenses and settling up", () => {
  it("full trip flow ends with everyone at zero", async () => {
    const { asha, ravi, meera, gid } = await tripGroup();

    // Asha pays the villa (₹9,000 split 3 ways), Ravi pays dinner (₹2,400, Meera had more: shares 1/1/2)
    await request(app).post(`/api/groups/${gid}/expenses`).set(auth(asha.token)).send({
      description: "Villa", category: "rent", amount: 900000, paidBy: asha.id, splitType: "equal",
      participants: [{ userId: asha.id }, { userId: ravi.id }, { userId: meera.id }], spentOn: "2026-11-21",
    }).expect(201);
    const dinner = await request(app).post(`/api/groups/${gid}/expenses`).set(auth(ravi.token)).send({
      description: "Dinner at Thalassa", category: "food", amount: 240000, paidBy: ravi.id, splitType: "shares",
      participants: [{ userId: asha.id, value: 1 }, { userId: ravi.id, value: 1 }, { userId: meera.id, value: 2 }],
    });
    expect(dinner.status).toBe(201);
    expect(dinner.body.expense.splits.find((s: { userId: number }) => s.userId === meera.id).amount).toBe(120000);

    let g = await request(app).get(`/api/groups/${gid}`).set(auth(meera.token));
    const bal = Object.fromEntries(g.body.members.map((m: { id: number; balance: number }) => [m.id, m.balance]));
    expect(bal).toEqual({ [asha.id]: 540000, [ravi.id]: -120000, [meera.id]: -420000 });
    expect(g.body.settleUp).toHaveLength(2);

    for (const t of g.body.settleUp) {
      await request(app).post(`/api/groups/${gid}/settlements`).set(auth(meera.token))
        .send({ fromUserId: t.from, toUserId: t.to, amount: t.amount }).expect(201);
    }
    g = await request(app).get(`/api/groups/${gid}`).set(auth(asha.token));
    expect(g.body.members.every((m: { balance: number }) => m.balance === 0)).toBe(true);
    expect(g.body.settleUp).toEqual([]);

    const list = await request(app).get("/api/groups").set(auth(ravi.token));
    expect(list.body.groups[0]).toMatchObject({ name: "Goa trip", memberCount: 3, myBalance: 0 });
  });

  it("rejects splits that don't add up and non-members as participants", async () => {
    const { asha, ravi, gid } = await tripGroup();
    const outsider = await signup("Zed");
    const bad = await request(app).post(`/api/groups/${gid}/expenses`).set(auth(asha.token)).send({
      description: "Taxi", amount: 1000, paidBy: asha.id, splitType: "exact",
      participants: [{ userId: asha.id, value: 500 }, { userId: ravi.id, value: 400 }],
    });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatch(/add up to 900/);

    const notMember = await request(app).post(`/api/groups/${gid}/expenses`).set(auth(asha.token)).send({
      description: "Taxi", amount: 1000, paidBy: asha.id, splitType: "equal",
      participants: [{ userId: asha.id }, { userId: outsider.id }],
    });
    expect(notMember.status).toBe(403);

    const float = await request(app).post(`/api/groups/${gid}/expenses`).set(auth(asha.token)).send({
      description: "Taxi", amount: 10.5, paidBy: asha.id, splitType: "equal", participants: [{ userId: asha.id }],
    });
    expect(float.status).toBe(400);
  });

  it("hides groups from non-members", async () => {
    const { gid } = await tripGroup();
    const outsider = await signup("Zed");
    expect((await request(app).get(`/api/groups/${gid}`).set(auth(outsider.token))).status).toBe(404);
    expect((await request(app).get(`/api/groups/${gid}/expenses`).set(auth(outsider.token))).status).toBe(404);
    expect((await request(app).get(`/api/groups/abc`).set(auth(outsider.token))).status).toBe(404);
  });

  it("edits, deletes (soft) and paginates expenses", async () => {
    const { asha, ravi, gid } = await tripGroup();
    const ids: number[] = [];
    for (let i = 1; i <= 5; i++) {
      const r = await request(app).post(`/api/groups/${gid}/expenses`).set(auth(asha.token)).send({
        description: `Snack ${i}`, amount: 100 * i, paidBy: asha.id, splitType: "equal",
        participants: [{ userId: asha.id }, { userId: ravi.id }],
      });
      ids.push(r.body.expense.id);
    }
    const page1 = await request(app).get(`/api/groups/${gid}/expenses?limit=2`).set(auth(ravi.token));
    expect(page1.body.expenses).toHaveLength(2);
    const page2 = await request(app).get(`/api/groups/${gid}/expenses?limit=2&before=${page1.body.nextCursor}`).set(auth(ravi.token));
    expect(page2.body.expenses.map((e: { id: number }) => e.id)).toEqual([ids[2], ids[1]]);

    const edit = await request(app).put(`/api/groups/${gid}/expenses/${ids[0]}`).set(auth(ravi.token)).send({
      description: "Snack 1 (fixed)", amount: 300, paidBy: ravi.id, splitType: "equal",
      participants: [{ userId: asha.id }, { userId: ravi.id }],
    });
    expect(edit.status).toBe(200);
    expect(edit.body.expense).toMatchObject({ description: "Snack 1 (fixed)", paidBy: ravi.id, amount: 300 });

    await request(app).delete(`/api/groups/${gid}/expenses/${ids[4]}`).set(auth(asha.token)).expect(204);
    await request(app).delete(`/api/groups/${gid}/expenses/${ids[4]}`).set(auth(asha.token)).expect(404);
    const all = await request(app).get(`/api/groups/${gid}/expenses?limit=50`).set(auth(asha.token));
    expect(all.body.expenses).toHaveLength(4);

    const activity = await request(app).get(`/api/groups/${gid}/activity`).set(auth(asha.token));
    expect(activity.body.activity[0].kind).toBe("expense_deleted");
  });

  it("won't remove a member who still owes money", async () => {
    const { asha, ravi, gid } = await tripGroup();
    await request(app).post(`/api/groups/${gid}/expenses`).set(auth(asha.token)).send({
      description: "Fuel", amount: 2000, paidBy: asha.id, splitType: "equal",
      participants: [{ userId: asha.id }, { userId: ravi.id }],
    });
    expect((await request(app).delete(`/api/groups/${gid}/members/${ravi.id}`).set(auth(asha.token))).status).toBe(409);
  });

  it("exports CSV and neutralises formula injection", async () => {
    const { asha, ravi, gid } = await tripGroup();
    await request(app).post(`/api/groups/${gid}/expenses`).set(auth(asha.token)).send({
      description: "=HYPERLINK(\"http://evil\")", amount: 500, paidBy: asha.id, splitType: "equal",
      participants: [{ userId: asha.id }, { userId: ravi.id }],
    });
    const csv = await request(app).get(`/api/groups/${gid}/export/expenses.csv`).set(auth(asha.token));
    expect(csv.headers["content-type"]).toMatch(/text\/csv/);
    expect(csv.text).toContain(`"'=HYPERLINK(""http://evil"")"`);
  });
});
