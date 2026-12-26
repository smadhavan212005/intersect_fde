# Beat

**A field companion for BDMs that also tells the manager whether a visit really happened.**

Beat is built for a distributor with about 800 retail outlets and 12 BDMs covering Tamil Nadu. It is a phone-first web app (installable, works with no signal) with a manager view on top.

The design rule: **the BDM must get something out of it.** If Beat were only a reporting chore, it would be filled in badly, which is exactly the problem with the visit log today. So the same five taps that run the counter conversation are the visit record.

- **BDM**: a plan for the week with a reason next to every shop, the shop's numbers and open promises before walking in, a five-step checklist that matches the conversation, and a "next stop" button at the end.
- **Store**: two questions, each answered with one tap. *Can this BDM visit then?* before, and *did they come?* after. Nothing else.
- **Admin** (the manager, TAs and the head office team): every visit with a grade for how sure we are the BDM was at that counter, what the shop itself said, what was discussed, what we promised, and where the time is going against where the money is.

## Quick start

Download the project from GitHub (**Code → Download ZIP**) and unzip it. Then, in the unzipped folder, run **one** command. It works whether or not Node.js is installed. If it is missing, Beat downloads its own private copy into the project folder (nothing is installed on your system, no admin rights needed).

| Your computer | Command |
|---|---|
| **macOS or Linux** | `sh start.sh` |
| **Windows** | double-click `start.bat`, or run `start.bat` |
| Node.js 20+ already installed | `npm start` |

**Tested on Linux.** The Windows and macOS scripts follow the same steps but I have not run them on those systems, so if one misbehaves, installing Node.js from [nodejs.org](https://nodejs.org) and running `npm start` is the fallback.

The first run takes a minute or two (it downloads Node.js if needed, installs the dependencies, and builds the app) and needs internet. After that it starts in seconds. It opens **http://localhost:3000**. Press **Ctrl+C** to stop.

Pick **BDM**, **Store** or **Admin**. Every PIN is `0000` for now. [docs/DEMO.md](docs/DEMO.md) is a five-minute walk through all three.

**From nothing, in one line** (works while the repository is public):

```bash
# macOS or Linux
curl -L https://github.com/smadhavan212005/intersect_fde/archive/refs/heads/main.tar.gz | tar xz && cd intersect_fde-main && sh start.sh
```
```powershell
# Windows PowerShell
iwr https://github.com/smadhavan212005/intersect_fde/archive/refs/heads/main.zip -OutFile beat.zip; Expand-Archive beat.zip .; cd intersect_fde-main; .\start.bat
```

---

## What the data says

Before building anything I tested the old log against the other three files. Every number below is computed by the app (Manager, **Old visit log**) and checked against the CSVs in the test suite.

| Finding | Number |
|---|---|
| Shops that make **60% of billing** (Tier A) | **75 of 820** (9%) |
| Share of visits those 75 shops received | **8.6%** |
| Visits per shop, top accounts vs. shops that bought nothing in six months | **6.8 vs 7.4** |
| Visits that went to shops making 10% of billing | **78%** |
| Outlet records that are the **same shop entered twice** (same owner, same pin) | **20 pairs** |
| Visits logged to a record that bills nothing while its twin carries the billing | e.g. Meenakshi Traders, Madurai: 16 visits on the record with 0 units, 195 units on its “– Branch” twin |
| Back-to-back visits too far apart to have happened (40 km/h, straight line) | 850 of 4,118 pairs |
| “Shop closed” visits that still log minutes | 395 of 474 |
| Distinct remark texts across 3,642 remarks | **8** |

Two of these change what the product has to do:

1. **Visit effort is spread evenly when value is concentrated.** So the plan has to rank shops by money at stake, and say why.
2. **“Which of three outlets was the BDM in?” is mostly not a location problem.** Of the 21 pairs of records within 50 m of each other, 20 have the same owner at the same pin. They are one counter entered twice. Only one pair is two different shops. So Beat treats same-owner neighbours as _twins_ (never an ambiguity), asks the manager to merge them, and keeps the counter-code check for the rare genuine shared wall.

Full method and cleaning rules: [docs/DATA-NOTES.md](docs/DATA-NOTES.md).

---

## How a visit is verified

Beat never claims proof. It grades the evidence and says how to read it.

| Grade | Meaning | Trust |
|---|---|---|
| Counter code confirmed | BDM scanned or typed the code on the sticker at that counter | Verified |
| Location matches | Phone within 100 m of the shop pin, good reading, no other shop close enough to confuse | Verified |
| Location near | In the neighbourhood (≤ 300 m) or a poor reading | Plausible |
| No pin to compare | Shop has no pin (108 do) | Plausible |
| Could be a neighbour | At the pin, but a _different_ shop is just as close | Unconfirmed |
| Away from pin | More than 300 m from the pin | Unconfirmed |
| No location shared | The BDM's word only | Unconfirmed |

Friction is only added where it is needed: a normal shop needs **one tap** (location is read once, never tracked). Only a genuine shared wall asks for the sticker code. Nothing is ever blocked: a BDM with no signal or no GPS still records the visit, and the manager sees the lower grade.

**The shop is the best witness.** A BDM can ask a shop for a visit window (morning, afternoon or evening). The shop says yes or no on its own phone. After the visit the shop is asked once, *did they come?*. That answer outranks anything from the BDM's phone: a **yes** settles a visit the location could not, and a **no** marks it _disputed_ on the admin screen however good the location looked. The answer is final once given, so it cannot be pressed out of a shop later, and silence is shown as "waiting for the shop", never as a failure.

Whether the _conversation_ happened is a separate question, and Beat does not pretend location answers it. Instead it records which of the five steps were covered, what the owner named as holding them back, what we promised, what was collected and ordered, and how long the BDM was at the counter. Promises become dated follow-ups that the BDM sees next time, so a conversation that did not happen shows up as a promise that never gets kept.

---

## Running it

`npm start` is all most people need. Everything else, including settings, resetting the data, letting another computer on your Wi-Fi try it, and developing, is in [docs/RUNNING.md](docs/RUNNING.md).

For developers:

```bash
npm run dev          # live reload: API on :3000, app on http://localhost:5173
npm run check        # typecheck, tests, build, requirements
npm run test:launch  # proves `npm start` really goes from a folder to a running app
npm run test:e2e     # a real browser, all three roles, including offline (needs Chrome)
```

The database is one file (`var/beat.db`), created on first run from the four CSVs in `database/seed-data/`. `npm run db:reset` starts it over.

### Project layout

```
beat/
├── frontend/          React app: BDM screens (phone) and manager screens (desktop)
│   └── src/  api/ components/ lib/ pages/bdm/ pages/admin/ pages/store/ styles/
├── backend/           Fastify API
│   ├── src/domain/       pure, unit-tested rules: verification, tiers, suggestions, cleaning
│   ├── src/services/     plan, visits, audit, manager queries
│   ├── src/routes/       HTTP endpoints (auth, BDM, manager)
│   ├── src/bootstrap/    first-run import of the CSVs
│   └── tests/            unit + API tests against the real data
├── database/          SQLite connection, migrations, and the four source CSVs (seed-data/)
├── shared/            types and the five-step checklists, imported by both sides
├── e2e/               browser smoke test, including the offline path
├── deploy/            the one-command launcher (start.mjs) and the requirements.txt generator
└── docs/              running it, architecture, data notes, demo script
```

---

## What I assumed

These are judgement calls. Each is easy to change, and each is worth confirming with the business.

**About the business**
- **The five things are the five you listed:** review the numbers, find what is holding them back, agree what we will do, collect, get the next order. The structure is the same for every outlet type so BDMs build one habit; what differs by type is the wording of each prompt and the short list of options (stock vs. EMI vs. HQ approval…). My wording is a first draft, in one file: [`shared/checklists.ts`](shared/checklists.ts).
- **Hold means no new orders**, so Beat does not suggest those shops (a BDM can still add one, for collection). **Dormant / Inactive** shops are still suggested if they used to bill. A blank status is shown as _Status unknown_ (77 shops).
- **Territory = the outlet's town.** Each BDM sees only their own shops. Covering for a colleague is not supported yet.
- **“This month vs last month” is the latest two months in billing** (July vs June). The files stop at July 2026, so until the next import the app says so rather than pretending otherwise.
- **Tiers are by six-month billing value:** A is the shops making the first 60%, B the next 30%, C the rest, and “No billing” for shops that bought nothing. Target gap between visits: A 10 days, B 21, C 35, no-billing 60.

**About the data**
- Billing is what shops **bought from us**, not what they sold. There is no sell-through, so “doing well” means “ordering”.
- Slash dates are day/month/year (every unambiguous row behaves that way). Town spellings, phone formats, credit terms and status casing are normalised; each rule is in the unit tests.
- **Two records with the same owner within 50 m are one counter** (a twin), not a shared wall.
- The outlet master has **820** records, not about 800, partly because of those duplicates.

**About verification**
- Thresholds: match ≤ 100 m, near ≤ 300 m, poor reading > 100 m accuracy, “shared wall” ≤ 50 m, travel check at 40 km/h. They live in one file ([`backend/src/domain/verification.ts`](backend/src/domain/verification.ts)).
- A QR sticker proves the BDM is _near the counter_, not that they are honest: a photo of it can be shared. That is acceptable for a first version and the next steps say how to harden it.
- Self-reported fields (collected, ordered) are shown as “as reported”. Beat has no invoices to compare them with.

**About use**
- **Three sign-ins, one PIN each, `0000` for now.** A BDM and a shop both pick a region, then themselves, then type the PIN. Admin members pick themselves from a short list. PINs are hashed, lock after five wrong tries, and admins can reset any BDM's or shop's PIN.
- **The sign-in lists names, so it can be hidden.** Set `ACCESS_CODE` and nothing is listed until the code is entered once on a device. Use it on any link reachable from the internet. Without it, anyone who can open the link can see the names and, with `0000`, sign in. That is a deliberate trade for ease while testing, and the server warns about it.
- **Regions are my grouping of the twelve towns** (North: Chennai, Vellore. West: Coimbatore, Tirupur, Erode, Salem. Central: Karur, Trichy, Thanjavur, Dindigul. South: Madurai, Tirunelveli). It is one small file: [`shared/regions.ts`](shared/regions.ts).
- **The admin members** (Sales Head, TA 1, TA 2, Operations Desk) are placeholders in [`database/seed-data/admins.csv`](database/seed-data/admins.csv). They all have the same powers for now.
- **A shop is one account, signed in as the shop itself**, using the outlet record. A shop entered twice therefore has two accounts until the duplicates are merged.
- One BDM, one phone. India time throughout.

## What I left out, on purpose

- **Dues.** The brief says to collect what is owed, but the files have credit terms and no invoices or ledger. Beat records what was collected and what was promised. It cannot say what _should_ have been collected. This is the biggest gap.
- **Order entry and stock.** Beat records that an order was placed and how many units. It does not create it.
- **Merging duplicate records.** Beat finds the twin pairs and shows their billing and visits side by side. The merge itself is a decision for whoever owns the master data.
- **Cover and territory changes**, per-BDM targets and incentives, an audit trail of edits.
- **Tamil.** Every string is in the UI code and none is hard to extract, but BDMs in the field would likely prefer it.
- **Reminders and push.** Promises show up in the app; nothing nudges a BDM yet.
- **Route optimisation** beyond “order by nearest next shop”.
- **Photos, voice notes, a native app.**
- **High availability and scale.** One SQLite file on one server is right for 12 BDMs and 820 shops. Back it up by copying the file (see deployment notes).

## What I would do next

1. **Replace `0000`** with real PINs and set `ACCESS_CODE` before anyone outside the room can reach it.
2. **Pilot with two Madurai BDMs for two weeks.** Measure the time per stop, the share of visits that are _verified_, and how many promises are kept. Get the BDMs' own verdict on the five prompts before anything else.
3. **Fix the data under it.** Merge the 20 twin pairs. Fill the 108 missing pins from counter-confirmed visits (Beat already suggests the pin). Make status mean one thing.
4. **Print stickers** for the few genuine shared walls and trial a harder check there: a short code the owner reads out, or a callback to the owner's number.
5. **Put it on a server.** Beat has no hosting files yet. Hosting it means a small server with a persistent disk and HTTPS (browsers only share location on secure pages). The sign-in screen already has an `ACCESS_CODE` for that day.
6. **Let a shop answer without signing in.** Many owners will not remember a PIN. Send the question to the owner's number on file (WhatsApp or SMS) as a one-tap link, and keep the sign-in for shops that want a history. That needs a messaging provider and approved templates.
7. **Connect invoices and dues,** so “what is owed” is a number the BDM sees before walking in and the manager can check.
8. **Close the loop with outcomes.** After the next billing import, compare shops visited with a promise kept against shops that were not, because verification tells you a visit happened, and billing tells you whether it mattered.
9. **Tamil, reminders, and cover for absent BDMs,** then roll out to the other ten.
10. **Sign in with a user number instead of picking a name.** Today the sign-in screen lists names to anyone who can open it. Give every user (BDM, shop and admin) a unique 5-digit number to sign in with, together with their PIN. Their registered email address can be typed in place of the number. No names are listed. This needs an email field, which the data does not have yet.
11. **Develop Beat into a mobile app,** building on the phone-first web app.

---

## Works on every screen

One app, three layouts, chosen by width rather than by device:

| | Phone (under 640 px) | Tablet (640 px and up) | Desktop (900 px and up) |
|---|---|---|---|
| **BDM** | One column, tabs along the bottom | A wider column, two-up shop cards | A left sidebar, the beat beside a "this week" panel, shop page in two columns |
| **Shop** | Two big questions, stacked | Questions side by side | The same, centred on the page |
| **Admin** | Tables become stacked cards, nav swipes | Tables scroll inside their card | Full tables, wide dashboard |
| **Sign-in** | A single column | A centred card | A split screen with the shopfront |

A browser test opens every screen for all three roles at phone, tablet and laptop widths and fails if any page scrolls sideways.

## Quality

- 63 automated tests: domain rules, the whole API against the real CSVs (access control, the visit lifecycle, idempotent retries, shared-wall ambiguity, twins, billing import, audit figures), plus a browser test that runs a visit offline.
- Strict TypeScript on both sides; a single contract in `shared/`.
- Privacy: the sign-in lists only a name and a town, never a phone number or an owner, and can be hidden behind an access code. A wrong PIN and an unknown account give the same error. Each kind of account can reach only its own screens, enforced on the server: a shop sees only its own questions, a BDM only their own territory.
- Security: hashed PINs, signed httpOnly session cookies, login lockout, same-origin checks on writes, strict CSP, territory isolation enforced on the server.
- Offline-first reads and writes: visits are made on the phone, queued, and sent in order. Every write is idempotent, so a retry cannot duplicate a visit.

More: [AI usage](AI-USAGE.md) · [architecture](docs/ARCHITECTURE.md) · [running it](docs/RUNNING.md) · [data notes](docs/DATA-NOTES.md) · [demo script](docs/DEMO.md)
