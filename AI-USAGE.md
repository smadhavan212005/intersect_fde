# AI usage

This project was built with an AI coding assistant. This page says which one, who decided what, how the work was checked, and one place where the AI got it wrong.

## In one paragraph

I brought the brief, the four data files, and the product direction. Over one long working session I described what I wanted, looked at what came back, ran it myself, and kept steering: new ideas, corrections, things to cut. The AI did the implementation: it analysed the data, wrote the code, the tests and the documentation, and then reworked them as my requirements changed. Commits are under my name only. This file, together with the separate AI-usage form, is where the AI's role is disclosed.

## Which AI

- **Claude Code** (Anthropic's coding agent), running inside VS Code, model **Claude Sonnet 5.5**. One continuous conversation, from the first analysis to the last commit.
- This repository was built with this one tool. No other AI tool was used on it.
- Not AI: the brief and the four CSV files were given to me. The fonts and libraries are open-source packages listed in `requirements.txt`.

## What I did

- **Set the direction.** The brief says to build for the BDM first and to make the visit evidence trustworthy. I turned that into "the five checklist steps are the visit record, so the BDM does one thing, not two".
- **Came up with product ideas and made the calls.** The ones that changed the project most:
  - Three separate sign-ins (BDM, Store, Admin) with region, then name, then PIN, every PIN `0000` for now.
  - The **slot flow**: the BDM books a visit slot, the shop says yes or no, and after the visit the shop says yes or no to "did they come?". This is the idea that makes the evidence independent of the BDM's own phone.
  - Admin as a group (manager, TA and others), not one manager.
  - Raising the **privacy concern** that BDM names should not be publicly visible.
- **Judged the result, and said so when it fell short.** I told the AI the UI looked like "perfectly made AI slop" with no life in it, and asked for a redesign. I asked for it to work on desktop, tablet and phone.
- **Shaped the project for the people who will use it.** A neat `frontend / backend / database` layout, unneeded files removed, no hosting (so those files were deleted), and a **one-command start from a downloaded ZIP, even on a machine without Node.js**. I also pointed out that Chrome is not a requirement.
- **Ran it myself.** I started the app locally and reported what I saw, including the bug described below.
- **Own the repository.** I choose what goes into it and I do the commits and the push.

## What I had the AI do

| Task | What the AI did | How it was checked |
|---|---|---|
| Understand the data | Profiled the four CSVs, found the quality problems, and measured where visit time goes against where billing is | Figures recomputed independently in Python; the app's audit numbers are asserted in the tests |
| Design the product | Proposed the five-step checklist per outlet type, the evidence grades, outlet tiers and the "suggest my day" ranking. Wrote down its assumptions in the README | The rules are small pure functions with unit tests; the assumptions are listed for me to confirm or change |
| Build it | Wrote the backend (API, database, migrations), the three-role frontend, offline queue, slots and shop confirmation | 63 automated tests, a real-browser test (including a visit made with the network off), and a launch test |
| Design and layout | Redesigned the interface and made it responsive | Screenshots of every screen at phone, tablet and desktop sizes, and an automated check for sideways scrolling |
| Tooling and docs | Wrote the one-command launcher, the Node.js bootstrap scripts, `requirements.txt`, and the documentation | A fresh ZIP of the committed files, started with one command, including with Node forced to look absent |

## One place the AI was wrong, and how it was caught

**The sign-in that blocked the person signing in.**

The AI added a protection against cross-site requests: any write whose `Origin` header does not match the server's `Host` is refused. It tested that protection and it passed.

When I ran the project locally with `npm run dev` and tapped a name to sign in, I got **"Cross-site request blocked"** on the login screen, and I sent the AI a screenshot together with the server log. The log showed the sign-in request returning 403. In development the app is served on port 5173 and passed through a proxy to the API on port 3000. The browser's `Origin` said `localhost:5173`, while the API saw `Host: localhost:3000`, so it refused my own sign-in.

The AI's mistake was in what it had tested: it had checked the dev setup only with read requests, never with a write going through the proxy, and it had reported the dev workflow as working. Running it for real exposed that.

The fix, which was also tested: the API now judges a write by the host the browser actually used (it trusts the proxy's forwarded host), and the dev proxy passes that along. A new test covers a write arriving through a proxy and also proves that a genuinely cross-site request is still refused. The browser test also signs in through the real pages, though against the built server rather than the dev proxy, so the dev proxy itself is still only covered by that API test and a manual check.

## Other corrections along the way

Smaller, and mostly caught by the AI checking its own output:

- **A wrong premise about "shared walls".** The AI's first design assumed neighbouring shops needed a QR sticker to tell apart. Looking at its own sticker sheet, it noticed two entries with the same name in different capitals. It checked and found that 20 of 21 co-located pairs are the same owner at the same pin, meaning the same shop entered twice. The design changed: those are now flagged as duplicates for the manager to merge, and the sticker check is kept only for genuinely different neighbours.
- **A wrong count.** It said Madurai had 55 shops; the tests, checked against the CSV in Python, said 67. The 55 was only the shops that have a map pin.
- **A style collision.** A CSS class name clash turned the big numbers on the shop page into green circles. A screenshot showed it.
- **A stale script.** After the folder restructure, a helper still pointed at the old build folder, which a test run exposed.

## What is not verified

- Everything was run and tested on Linux in desktop Chrome. The Windows and macOS start scripts follow the same steps but have **not been run on those systems**, and nothing has been tried on a real phone or tablet.
- Several choices are the AI's and are unconfirmed: the grouping of the 12 towns into four regions, the wording of the per-outlet-type checklist prompts, the placeholder admin members, the evidence thresholds, and treating "Hold" as "no new orders". They are listed under "What I assumed" in the README.
