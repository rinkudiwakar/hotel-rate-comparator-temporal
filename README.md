# Hotel Rate Comparator using Temporal Workflows

Built by Rinku Diwakar, NIT Jalandhar, for the TriPare full-stack assignment.

Stack: React + TypeScript, Node.js + TypeScript, Temporal SDK, Express, Vitest.

The idea is simple: search two hotel suppliers at the same time and return the cheapest rate. The hard part is that suppliers fail, return nothing, or take too long, so I used a Temporal workflow to handle retries, timeouts, partial failures and cancellation properly instead of putting all of that logic inside one API request.

Live demo: https://hotel-rate-comparator-temporal.vercel.app Temporal workers cannot run on Vercel, so the deployed version uses a small serverless function with the same comparison logic and mock suppliers. The main assignment implementation is the Temporal workflow that runs locally with the steps below.

---

## Architecture

```mermaid
flowchart LR
  UI["React + TS frontend<br/>City · Check-in · Check-out"] -->|"POST /api/search-hotels"| API["Express API<br/>validation + Temporal client"]
  API -->|"start workflow<br/>hotel-search-{requestId}"| T["Temporal Server"]
  T --> W["hotelSearchWorkflow<br/>parallel fan-out · 5s budget<br/>CancellationScope"]
  W -->|"activity, retry x3"| A["Supplier A<br/>GET /supplierA/hotels"]
  W -->|"activity, retry x3"| B["Supplier B<br/>GET /supplierB/hotels"]
  A --> S["Deterministic selection<br/>cheapest wins · tie → Supplier A"]
  B --> S
  S -->|"best rate + comparison"| API --> UI
  UI -.->|"DELETE /api/search-hotels/:id<br/>Cancel search"| API
```

### Why I used Temporal
- **Work survives restarts:** if the worker restarts mid-search, Temporal resumes the workflow instead of losing the request.
- **Retries as policy:** transient supplier failure is retried by Temporal (3 attempts, backoff), not hand-rolled loops in request handlers.
- **Timeouts and cancellation built in:** each supplier gets a 5s budget via `CancellationScope` + workflow timer; the slow activity is cancelled and the search proceeds with the other result. User cancellation cancels the whole workflow gracefully.
- **Easy to debug:** every search shows up in the Temporal UI with its history, retries and failures, so a misbehaving supplier is easy to trace.

---

## Setup

Prerequisites: Node.js 18+, npm, and a Temporal dev server.

```bash
# 1. Install dependencies
npm install

# 2. Start Temporal dev server (separate terminal)
temporal server start-dev
#    No Temporal CLI? Docker alternative:
#    docker run --rm -p 7233:7233 -p 8233:8233 temporalio/temporal:latest server start-dev --ip 0.0.0.0
#    Temporal UI: http://localhost:8233

# 3. Run everything (API + worker + frontend)
npm run dev
#    Frontend: http://localhost:5173   API: http://localhost:4000
```

Or run each part separately:

| Script | What it runs |
|---|---|
| `npm run dev` | API + Temporal Worker + Frontend together (concurrently) |
| `npm run dev:frontend` | Vite React app on :5173 |
| `npm run dev:backend` | Express API + mock suppliers on :4000 |
| `npm run dev:worker` | Temporal Worker (task queue `hotel-search`) |
| `npm test` | Vitest scenario test suite |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run build` | Typecheck + production frontend build |

Environment variables (see `.env.example`): `PORT`, `TEMPORAL_ADDRESS` (default `localhost:7233`), `TEMPORAL_NAMESPACE`, `TEMPORAL_TASK_QUEUE`, `SUPPLIER_BASE_URL`.

---

## API

```bash
# Search (starts a Temporal workflow, waits for result)
curl -X POST http://localhost:4000/api/search-hotels \
  -H "Content-Type: application/json" \
  -d '{"city":"Goa","checkIn":"2027-01-10","checkOut":"2027-01-12"}'
# -> { workflowId, best:{hotelId,name,price,supplier}, comparison:[...], city, checkIn, checkOut }

# Cancel a running search
curl -X DELETE http://localhost:4000/api/search-hotels/hotel-search-<requestId>

# Mock suppliers (hotelId, name, price)
curl "http://localhost:4000/supplierA/hotels?city=Goa"
curl "http://localhost:4000/supplierB/hotels?city=Goa"
```

### Simulating supplier behaviour
Seeded deterministic catalogue for Goa / Delhi / Mumbai / Jaipur (Jaipur is an exact tie), generated rates for any other city. Failure modes via `scenario` (also selectable in the UI dropdown):

| Scenario | Behaviour |
|---|---|
| `a-fails` | Supplier A returns HTTP 502, B succeeds |
| `b-slow` | Supplier B takes 6s → cancelled at 5s budget, result from A |
| `flaky-a` | Supplier A fails twice, succeeds on 3rd attempt (retry policy) |
| `a-empty` / `both-empty` | Empty list(s) → available result / "No hotels found" |
| `both-fail` | Both suppliers 502 → clear error |
| `?delayMs=800&failTimes=2` | Explicit overrides on supplier endpoints |

---

## Scenario coverage (all 10 required scenarios)

`npm test` — `tests/scenarios.test.ts` (12 tests: the 10 scenarios below plus request validation).

| # | Required scenario | Expected | Covered by |
|---|---|---|---|
| 1 | Supplier A cheaper | Return A | unit test 1 |
| 2 | Supplier B cheaper | Return B | unit test 2 |
| 3 | Both same rate | Deterministically pick A | unit test 3 (+ pure `selectBestRate`) |
| 4 | A fails, B succeeds | Return B, A marked failed | unit test 4 |
| 5 | Both fail | Error | unit test 5 |
| 6 | One returns empty | Use available result | unit test 6 |
| 7 | Both return empty | "No hotels found" | unit test 7 |
| 8 | One supplier >5s | Cancel slow activity, proceed with one | unit test 8 (timeout race) + workflow `CancellationScope` |
| 9 | A fails 2× before success | Succeeds within retry policy | unit test 9 + Temporal activity retry `maximumAttempts: 3` |
| 10 | User cancels mid-way | Workflow stops gracefully | unit test 10 (AbortSignal) + `DELETE` endpoint → `handle.cancel()` |

**Honest testing note:** tests exercise the pure selection logic and an orchestration helper (`src/shared/orchestrate.ts`) that mirrors the workflow semantics exactly (parallel fan-out, 5s timeout race, 3-attempt retry, cancellation, partial-failure handling). The Temporal workflow (`src/temporal/workflows.ts`) implements the same rules with Temporal primitives. A full Temporal test-server workflow test was the planned next step; the helper-based suite keeps tests fast and deterministic without a running Temporal server.

---

## Design decisions

- **Deterministic tie-break:** lowest price wins; exact tie always picks **Supplier A** (also stable by `hotelId` within a supplier). Same input → same output, every run.
- **5s supplier budget:** each supplier activity races a 5s workflow timer inside its own `CancellationScope`; on timeout the slow activity is cancelled and the search proceeds with the available result instead of blocking the user.
- **Retry policy:** activities retry up to 3 attempts with backoff — "fails twice, then succeeds" works; permanent failures surface after the policy is exhausted.
- **Partial failure is success:** one supplier failing/empty/timing out never fails the search if the other returned hotels. Only both-fail → error, both-empty → "No hotels found".
- **Cancellation:** frontend generates `requestId`, so it knows the `workflowId` before the search returns and can cancel mid-flight; cancellation propagates through the workflow and activities stop gracefully.
- **Comparison in response:** API returns not just the winner but each supplier's status + cheapest offer, so the UI shows *why* the winner won — and debugging supplier behaviour is trivial.
- **Validation first:** city required, valid dates, check-out after check-in — rejected with 400 before any workflow starts.

## Project structure

```
src/
  shared/    types.ts · selection.ts (deterministic cheapest) · orchestrate.ts (tested semantics) · validation.ts
  temporal/  workflows.ts · activities.ts (supplier fetch + abort timeout) · worker.ts
  server/    index.ts (Express API + mock suppliers) · suppliers.ts (seeded catalogue)
  frontend/  App.tsx · main.tsx · styles.css · index.html (Vite + React + TS)
tests/       scenarios.test.ts (all 10 scenarios + validation)
```

## Limitations & assumptions

- Mock suppliers are in-process Express endpoints with seeded data; prices are per-night INR and do not vary by date/guests.
- No auth, persistence, or booking step — scope is search + compare, per assignment.
- Workflow tests use the orchestration-helper mirror (see note above) rather than a Temporal test server.
- Supplier budget (5s) and retry attempts (3) are constants; in production these would be config per supplier.
- Frontend polls via a single blocking request; a production version would use workflow queries/signals or websockets for live supplier status.

## Demo walkthrough (for interview)

1. `temporal server start-dev`, then `npm run dev`. Open the frontend and Temporal UI (:8233) side by side.
2. Search **Goa** → B wins (₹3,950 vs ₹4,200); show the workflow execution + both activities in Temporal UI.
3. Search **Jaipur** → exact tie → Supplier A, deterministically.
4. Pick scenario **"B slow (>5s)"** → result returns from A at ~5s; slow activity cancelled in workflow history.
5. Pick **"A fails twice, then succeeds"** → watch activity retries in Temporal UI, final success.
6. Start a slow search and hit **Cancel search** → workflow cancelled gracefully.
7. Live change example: change `SUPPLIER_BUDGET_MS` or tie-break rule in `selection.ts`, rerun `npm test`.

## Submission checklist

- [x] Frontend form (city, check-in, check-out), loading, success (name/price/supplier), clear error, TypeScript
- [x] Backend `/api/search-hotels` + Temporal workflow, parallel suppliers, cheapest selection
- [x] Mock suppliers `/supplierA/hotels`, `/supplierB/hotels` with delays/timeouts/empty/errors
- [x] All 10 scenario tests + coverage table above
- [x] README setup, run scripts (frontend/backend/worker), limitations/assumptions
- [x] Pushed to GitHub (public repo)
- [ ] Grant **read access to kaushal@tripare.com**
