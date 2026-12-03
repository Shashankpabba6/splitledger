# SplitLedger

A full-stack app for splitting shared expenses (trips, flats, dinners) and settling up with the
**fewest possible payments**.

**React + TypeScript** frontend, **Node/Express + TypeScript** API, **SQLite**, JWT auth, and the
whole thing runs with one `docker compose up`.

![group view](docs/screenshots/group.png)

## Features

- **Accounts:** register / log in (bcrypt + JWT), rate-limited auth endpoints, no account enumeration on login
- **Groups:** create groups with a currency, add members by email, remove members (blocked while they still owe money)
- **Expenses** with four split modes:
  - **equal** · **exact amounts** · **percentages** · **shares** (e.g. 3 nights vs 2 nights)
  - live per-person preview while typing, plus edit and soft-delete
- **Balances and settle-up:** each member's net position, plus a simplified list of who should pay whom
- **Activity feed:** every add / edit / delete / payment, with who did it
- **CSV export** of a group's expenses (with spreadsheet formula-injection protection)
- Cursor-paginated expense list, responsive layout, and dark mode

<p float="left">
  <img src="docs/screenshots/add-expense.png" width="62%" />
  <img src="docs/screenshots/mobile.png" width="30%" />
</p>

## Quick start

```bash
docker compose up --build
# open http://localhost:8080
# demo login: asha@demo.splitledger.app / demo-password
```

Demo data is seeded on first start (`SEED_DEMO=true`). Set `JWT_SECRET` in the environment for anything
beyond local use.

### Local development

```bash
cd server && npm install && JWT_SECRET=dev SEED_DEMO=true npm run dev   # API on :4000
cd client && npm install && npm run dev                                # UI on :5173, proxies /api -> :4000
cd server && npm test                                                  # vitest + supertest
```

## Architecture

```mermaid
flowchart LR
    B[Browser<br/>React + React Query] -->|/ and /assets| N[nginx<br/>static build]
    B -->|/api/*| N
    N -->|proxy_pass| A[Express API<br/>zod validation, JWT]
    A --> D[(SQLite<br/>WAL mode, volume)]
```

| | |
|---|---|
| `client/` | Vite + React 18 + TypeScript, React Router, TanStack Query for server state. Plain CSS, no UI kit |
| `server/` | Express 4 + TypeScript (ESM), better-sqlite3, zod, helmet, express-rate-limit |
| `docker-compose.yml` | `api` (Node 22, non-root, healthcheck, SQLite on a named volume) + `web` (nginx serving the build and proxying `/api`) |
| `.github/workflows/ci.yml` | typecheck + tests (server), build (client), `docker compose build` |

### API

| method | path | |
|---|---|---|
| POST | `/api/auth/register`, `/api/auth/login` | returns `{ token, user }` |
| GET | `/api/auth/me` | |
| GET / POST | `/api/groups` | list (with *my balance* per group) / create |
| GET | `/api/groups/:id` | members with balances, simplified settle-up, totals |
| POST / DELETE | `/api/groups/:id/members[/:userId]` | |
| GET / POST | `/api/groups/:id/expenses` | `?limit=20&before=<id>` keyset pagination |
| PUT / DELETE | `/api/groups/:id/expenses/:expenseId` | delete is a soft delete |
| GET / POST | `/api/groups/:id/settlements` | record a payment |
| GET | `/api/groups/:id/activity` | |
| GET | `/api/groups/:id/export/expenses.csv` | |

Non-members get a `404` for a group (not a `403`), so group ids can't be probed.

## The interesting bits

### Money is integers, and splits always add up

All amounts are stored in minor units (paise / cents). ₹1,000 split three ways can't be ₹333.33 × 3, because a
paisa goes missing. `server/src/domain/splits.ts` uses the **largest-remainder method**. Everyone gets the floor
of their exact share, and the leftover paise go to the largest fractional parts (ties broken by user id, so the
result is deterministic). The same rule handles percentages and shares. A test sweeps thousands of
amount / participant combinations and checks that the parts always sum to the total.

### Fewest payments to settle up

Balances are netted per person: what they paid, minus their shares, plus or minus settlements.
`simplifyDebts` then repeatedly matches the largest debtor with the largest creditor. Every step zeroes at
least one person, so a group of *n* needs at most *n − 1* payments, and chains like A → B → C collapse into
A → C. (The exact minimum is NP-hard; greedy is what production apps use.) A randomised test checks the
*n − 1* bound and that applying the transfers really does leave everyone at zero.

### Other details

- Every write and its activity-log entry run in one SQLite transaction.
- The client computes a live split preview with the same algorithm, but the server always recomputes. The client
  is never trusted for amounts.
- Zod validates all input. Errors come back as `{ error, details: [{ path, message }] }` and show up next to the form.
- CSV cells starting with `= + - @` are prefixed so a malicious description can't run as a formula in Excel.
- The date picker defaults to the *local* date, not `toISOString()` (UTC), which would be "yesterday" in India
  after midnight.

## Tests

```
server/test/splits.test.ts     split maths: rounding, determinism, validation, sum invariant sweep
server/test/balances.test.ts   netting, chain collapse, randomised n-1 bound + zero-sum check
server/test/api.test.ts        auth, a full trip flow ending at zero, authorisation, pagination,
                               edit/delete, member removal rules, CSV export
server/test/seed.test.ts       demo data is consistent
```

The Docker build runs the test suite, so a broken build never produces an image.

## What I'd add next

- Invite links for people without an account yet
- Recurring expenses (rent, subscriptions)
- Multi-currency groups with a stored FX rate per expense
- Swap SQLite for Postgres if it ever needs more than one API instance (the SQL is portable)
