# Data notes

What is in the four files, what was wrong with them, and what Beat does about it. Every row is accounted for at first run: the importer logs counts and anything it had to skip. On these files, nothing is skipped.

## Counts

| File | Rows | Notes |
|---|---|---|
| `outlets.csv` | 820 | Not “about 800”. Includes duplicate records (below) |
| `billing-monthly.csv` | 2,142 | Feb to Jul 2026. 41 rows are zero. No negatives. No missing outlets |
| `visit-log.csv` | 5,904 | 1 May to 31 Jul 2026. 12 BDMs |
| `bdms.csv` | 12 | One territory each, one per town |

Billing: **279** shops billed in July (the brief says about 290). **213** billed in February to June but not July (“stopped ordering”). **328** billed nothing in six months.

## Cleaning rules

| Problem | Rule |
|---|---|
| Town: `KARUR`, `Karur`, `Mdu`, `Madras`, `CBE`, `Nellai`, `Tanjore`, `Tiruchirappalli`, `Tiruppur`… | Lower-cased and aliased, then matched to the BDM whose territory it is. All 820 resolve |
| Status: `ACTIVE`, `active`, `Active`, blank | Four values: Active, Dormant, Hold, Inactive. Blank becomes “Unknown” (77 shops) |
| Credit: `30`, `30 days`, `COD`, `0`, blank | A number of days. COD is 0. Blank is “not recorded” |
| Phone: `+91 88889 93434`, `62215-26210`, `917204082411`, `0`, blank | `+91XXXXXXXXXX`, or none (57 blank, 32 are just `0`) |
| Onboarded dates in three formats | `dd/mm/yyyy`, `yyyy-mm-dd`, `dd-Mon-yy`. Slash dates are day-first |
| Visit dates in two formats | Same rule |
| Purpose: 10 spellings of 6 purposes (`routine`, `Routine visit`, `followup`, `Follow up`…) | Six purposes plus “Not recorded” |
| 108 shops have no pin | Kept. Visits to them are graded “no pin to compare” |

## The outlet master has duplicates

42 records sit within 50 m of another record. That sounds like shops sharing walls. It is not: **20 of the 21 pairs have the same owner** (and 15 have the same name differing only in capitals, 5 are “… – Branch”), at the **same pin to the metre**. Only one pair (OA0280 Poorvika Cellpoint and OA0620 Ganesh Infotech, Erode, 45 m apart) is two different shops.

Consequences, visible in the old-log audit:

- Billing and visits are often split across the pair. Meenakshi Traders (OA0169, Madurai) has 16 logged visits and no billing; “Meenakshi Traders – Branch” (OA0812) has 195 units.
- No amount of location precision can say which of two records of the same counter a BDM stood in.

So Beat calls same-owner neighbours **twins**: not an ambiguity in verification, listed for the manager to merge. Different-owner neighbours stay as **neighbours** and are what the counter sticker is for.

## Tiers

Six-month billing value, ranked. A is the shops that make the first 60% of value (75 shops), B the next 30% (112), C the remaining 10% (305), and N the 328 that bought nothing. The top 10% of shops make 63% of value; the top 20% make 87%.

## Old log audit

The audit page and `backend/tests/api.test.ts` assert these figures, which were first computed independently in Python from the CSVs:

| Check | Count |
|---|---|
| Visits on a Sunday | 212 |
| Same BDM, same shop, same day, logged again | 223 extra rows |
| Visit to a shop outside the BDM's territory | 286 |
| Visit to a shop on Hold or Inactive | 1,072 |
| Check-in before 07:00 or after 20:00 | 31 of 5,890 timed |
| “shop closed” with minutes logged | 395 of 474 |
| No duration | 811 |
| Remark texts | 8 distinct across 3,642 |
| Consecutive same-day visits that cannot have happened at 40 km/h in a straight line | 850 of 4,118 |

A flag says an entry cannot be relied on. It is not an accusation: cross-territory visits may be cover, Sunday visits may be real.

## One more check, not in the app

Do shops that get more visits grow? Grouping shops that billed in June by visits in May and June, the average June-to-July change in units is about the same in the three large groups (+0.5 units for 0 to 8 visits). The 15 shops with 9 or more visits fell by 4 units on average, a small and odd group. The old log shows no link between visiting more and ordering more. This is an informal check on one month of data, and it says little about causes (BDMs may visit shops that are already in trouble), so treat it as a reason to measure outcomes properly in the pilot, not as a finding.
