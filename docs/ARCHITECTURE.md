# Architecture

```
 phone (React PWA)                         server (Fastify)                       disk
┌────────────────────────┐   JSON / HTTPS  ┌────────────────────────────┐      ┌──────────┐
│ screens                │ ──────────────► │ routes  (validate, authz)  │      │ beat.db  │
│ offline write queue    │                 │ services (plan, visits, …) │ ───► │ SQLite   │
│ read cache per user    │ ◄────────────── │ domain  (pure rules)       │      │ (WAL)    │
└────────────────────────┘                 └────────────────────────────┘      └──────────┘
        shared/  ── types and the five-step checklists, imported by both sides
        database/ ── connection, migrations, source CSVs
```

## Why it is built this way

| Choice | Reason |
|---|---|
| **Server decides every grade.** The phone sends raw evidence (a location reading, a typed code); the server computes the verification. | A BDM cannot claim a grade by editing a request |
| **One SQLite file, one process** | Twelve users. No infrastructure to run, trivial to back up, and tests run against an in-memory copy of the real schema |
| **Pure domain layer** (`backend/src/domain`) | The rules the business may want to argue with (thresholds, tiers, suggestion scoring, cleaning) are small functions with unit tests, with no database in them |
| **Client-made visit ids, idempotent writes** | A dropped response followed by a retry cannot create a second visit. This is what makes the offline queue safe |
| **Whole-list plan updates** | A plan is “this ordered list for this day”. Replays and reordering are trivially correct; last write wins |
| **Source CSVs are read once** | After first run the app owns the data. Billing is the one feed that is re-imported, from the manager screen |
| **Visits on the phone first** | Every tap is saved locally as it happens, so a dead signal, a dead battery or a closed tab loses nothing |

## Data model

| Table | Holds |
|---|---|
| `users` | 12 BDMs and the admin members (manager, TAs, others), with a hashed PIN. `pin_set_at` signs out older sessions when a PIN is reset |
| `outlets` | The cleaned master, which is also the shop's sign-in (own PIN): type, owner, pin, status, counter code, `neighbours_json` (different owner within 50 m), `twins_json` (same owner within 50 m) |
| `billing` | Units and value per outlet per month |
| `legacy_visits` | The old log, normalised. Kept for history and the audit. Never treated as evidence |
| `plan_stops` | A BDM's ordered shops per day |
| `visits` | New visits: check-in time, location reading, distance, grade, steps, collected, ordered, and the shop's own answer (`shop_confirmation`). `is_demo` marks sample data |
| `slots` | A BDM's request for a visit window, and the shop's yes or no |
| `commitments` | Promises from visits (help, collection, order, revisit) with a due date and status |
| `settings`, `schema_migrations` | Generated secret, seed report, applied migrations |

## Rules in one place

| Rule | File |
|---|---|
| Verification grades and thresholds | `backend/src/domain/verification.ts` |
| Tiers (60/30/10 by value), shop state (growing, steady, declining, stopped ordering, never) | `backend/src/domain/metrics.ts` |
| Which shops to suggest and the one-line reason; visit cadence per tier | `backend/src/domain/suggestions.ts` |
| Cleaning of towns, dates, phones, credit terms, statuses, purposes | `backend/src/domain/normalize.ts` |
| The five steps and the wording and options per outlet type | `shared/checklists.ts` |
| Twins vs neighbours | `backend/src/services/outlet-geo.ts` |
| Audit of the old log | `backend/src/services/audit.ts` |

## API

All under `/api`. JSON in and out. Errors look like `{ "error": { "code", "message", "details?" } }`.

**Session:** `GET /auth/config` · `GET /auth/directory` (names for the sign-in lists; only a name and a town) · `POST /auth/gate` (the optional site access code) · `POST /auth/login` (`{ role, id, pin }`) · `POST /auth/logout` · `GET /me`

**BDM** (own territory only, enforced on the server):
`GET /week` · `PUT /plan/:date` · `POST /plan/:date/tidy` · `GET /suggestions` · `GET /outlets` · `GET /outlets/:id` · `POST /slots` · `POST /slots/:id/cancel` · `POST /visits/check-in` · `POST /visits/:id/code` · `POST /visits/:id/complete` · `GET /visits/:id` · `GET /follow-ups` · `PATCH /follow-ups/:id`

**Store** (own shop only):
`GET /store/home` · `POST /store/slots/:id/answer` · `POST /store/visits/:id/answer`

**Admin:**
`GET /admin/overview` · `GET /admin/visits` · `GET /admin/neglected` · `GET /admin/audit` · `GET /admin/users` · `POST /admin/users/:id/pin` · `GET /admin/outlets` · `POST /admin/outlets/:id/store-pin` · `GET|POST /admin/outlets/:id/pin` · `POST /admin/outlets/:id/code` · `POST /admin/import/billing` (text/csv) · `GET /admin/stickers` · `POST|DELETE /admin/demo`

Plus `GET /healthz`.

## Security

- **Three kinds of account:** BDMs, admins and shops. Each screen's API checks the kind, so a shop cannot read a visit and a BDM cannot reach admin data. A shop sees only its own questions.
- **Who is listed before sign-in** is controlled by an optional site access code. With it set, no names are returned until the device has entered it. Without it, the lists (name and town only, never a phone or an owner) are public, which is why the server warns at startup.
- **A wrong PIN and an unknown account** give the same error after the same work. Only real accounts count toward the five-tries lockout, so guessing ids cannot lock anyone out.
- PINs are scrypt-hashed. Sessions are HMAC-signed, `httpOnly`, `SameSite=Lax`, and `Secure` over HTTPS. Five wrong PINs lock that user for five minutes. A PIN reset signs the account out everywhere.
- Write requests carrying an `Origin` header must match the site, so another site cannot post with a BDM's cookie.
- Every input is validated with Zod. A strict Content-Security-Policy and the usual headers are set. Rate limiting is global and tighter on login.
- A BDM cannot read or write another territory's shops or visits. Counter codes are never sent to BDM clients. They are only sent in the manager's sticker sheet.
- Location is read once, at check-in, and stored with that visit. It is never tracked in between.
- Every account starts on one default PIN; the server warns about it and about an open sign-in at startup.

## Offline behaviour

- **Reads:** `GET`s go to the network first. If the network is down, the last good response for that user is served from the phone (`localStorage`, capped, cleared on sign-out). Today's shops are pre-fetched so they open with no signal at the counter.
- **Writes:** check-in, completion, plan changes and follow-up updates go through a queue (`frontend/src/api/queue.ts`). Retryable failures (no network, 5xx, 429) wait and are sent in order; real rejections (400, 403, 409…) surface to the screen or land in a “not accepted” list.
- **The app shell** is cached by a small service worker that never touches `/api`.
- Device clocks are trusted only if plausible (not in the future, not older than 36 hours). Otherwise the server's time is used and the visit is flagged.

## Layout

Phone is the base stylesheet; later `min-width` rules widen it (tablet at 640 px, desktop at 900 px). At desktop width the BDM's bottom tabs become a sidebar by CSS alone: the same markup, different layout. Admin tables are real tables on wide screens and stacked cards on phones. Each cell's label is copied from its column header at runtime (`frontend/src/lib/stackTables.ts`), so adding a column needs no extra markup.

## Testing

| Layer | Tool | What it covers |
|---|---|---|
| Domain | Vitest | Verification, tiers, suggestions, cleaning, dates, geo, PINs, checklists |
| API | Vitest + Fastify `inject`, real CSVs, in-memory DB | Import counts, sign-in and lockout, access control, planning, the visit lifecycle, retries, shared-wall ambiguity, twins, billing import, audit figures |
| Browser | Playwright core + Chrome | An online visit, an offline visit with a reload, sync with no duplicates, the manager view |

## If it ever needs to grow

The server keeps no state in memory that matters (the login lockout counter and the audit cache are the only exceptions), so it is close to stateless. Replace `better-sqlite3` access (`database/`, `backend/src/services/`) with Postgres and the rest holds. Sessions are signed cookies, so no shared session store is needed.
