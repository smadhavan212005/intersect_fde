import { describe, expect, it } from 'vitest';
import { normalizeCreditDays, normalizePhone, normalizePurpose, normalizeStatus, parseDate, townKey } from '../src/domain/normalize.js';
import { addDays, istDate, weekDates, weekStart } from '../src/domain/dates.js';
import { distanceM, neighbourMap, nearestRoute } from '../src/domain/geo.js';
import { buildMetrics, classifyState } from '../src/domain/metrics.js';
import { verifyCheckIn, trustOf } from '../src/domain/verification.js';
import { rankSuggestions, scoreOutlet } from '../src/domain/suggestions.js';
import { codesMatch, hashPin, verifyPin } from '../src/domain/pin.js';
import { CHECKLISTS, STEP_KEYS, OUTLET_TYPES } from '../../shared/checklists.js';

describe('normalisation', () => {
  it('reads the three date formats in the files, slash dates as day/month', () => {
    expect(parseDate('22/12/2024')).toBe('2024-12-22');
    expect(parseDate('2020-11-17')).toBe('2020-11-17');
    expect(parseDate('18-Sep-24')).toBe('2024-09-18');
    expect(parseDate('05/05/2026')).toBe('2026-05-05');
    expect(parseDate('31/02/2026')).toBeNull();
    expect(parseDate('')).toBeNull();
  });

  it('maps every town spelling to one key', () => {
    for (const t of ['Mdu', 'MADURAI', 'madurai']) expect(townKey(t)).toBe('madurai');
    for (const t of ['Madras', 'CHENNAI']) expect(townKey(t)).toBe('chennai');
    for (const t of ['Tanjore', 'thanjavur']) expect(townKey(t)).toBe('thanjavur');
    for (const t of ['Tiruppur', 'TIRUPUR']) expect(townKey(t)).toBe('tirupur');
    expect(townKey('Tiruchirappalli')).toBe(townKey('Trichy'));
    expect(townKey('Nellai')).toBe(townKey('Tirunelveli'));
    expect(townKey('Cbe')).toBe(townKey('Coimbatore'));
  });

  it('cleans phones, credit terms, status and purpose', () => {
    expect(normalizePhone('+91 88889 93434')).toBe('+918888993434');
    expect(normalizePhone('62215-26210')).toBe('+916221526210');
    expect(normalizePhone('917204082411')).toBe('+917204082411');
    expect(normalizePhone('0')).toBeNull();
    expect(normalizePhone('')).toBeNull();
    expect(normalizeCreditDays('COD')).toBe(0);
    expect(normalizeCreditDays('30 days')).toBe(30);
    expect(normalizeCreditDays('45')).toBe(45);
    expect(normalizeCreditDays('')).toBeNull();
    expect(normalizeStatus('ACTIVE')).toBe('Active');
    expect(normalizeStatus('')).toBe('Unknown');
    expect(normalizePurpose('followup')).toBe('Follow-up');
    expect(normalizePurpose('Follow up')).toBe('Follow-up');
    expect(normalizePurpose('routine')).toBe('Routine');
    expect(normalizePurpose('')).toBe('Not recorded');
  });
});

describe('dates', () => {
  it('uses India time for the calendar day', () => {
    expect(istDate(new Date('2026-08-14T18:29:00Z'))).toBe('2026-08-14');
    expect(istDate(new Date('2026-08-14T18:31:00Z'))).toBe('2026-08-15');
  });
  it('weeks run Monday to Sunday', () => {
    expect(weekStart('2026-08-16')).toBe('2026-08-10'); // Sunday belongs to the week before
    expect(weekDates('2026-08-12')[0]).toBe('2026-08-10');
    expect(weekDates('2026-08-12')[6]).toBe('2026-08-16');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('geo', () => {
  it('measures distance and finds shops that share a wall', () => {
    expect(Math.round(distanceM(9.9252, 78.1198, 9.9252, 78.1198))).toBe(0);
    expect(distanceM(9.9252, 78.1198, 9.9262, 78.1198)).toBeGreaterThan(100);
    const near = neighbourMap(
      [
        { id: 'a', lat: 9.9252, lon: 78.1198 },
        { id: 'b', lat: 9.92525, lon: 78.11985 },
        { id: 'c', lat: 9.9352, lon: 78.1298 },
      ],
      50,
    );
    expect(near.get('a')!.map((n) => n.id)).toEqual(['b']);
    expect(near.get('c')).toEqual([]);
  });
  it('orders a route by nearest next stop and keeps shops without pins last', () => {
    const route = nearestRoute([
      { id: 1, lat: 10, lon: 78 },
      { id: 2, lat: 10.5, lon: 78 },
      { id: 3, lat: 10.01, lon: 78 },
      { id: 4, lat: null, lon: null },
    ]);
    expect(route.map((r) => r.id)).toEqual([1, 3, 2, 4]);
  });
});

describe('billing metrics', () => {
  it('classifies what a shop is doing now', () => {
    expect(classifyState([0, 0, 0, 0, 0, 0])).toBe('never');
    expect(classifyState([3, 2, 1, 4, 2, 0])).toBe('quiet');
    expect(classifyState([0, 0, 0, 0, 0, 2])).toBe('growing');
    expect(classifyState([4, 4, 4, 4, 5, 3])).toBe('declining');
    expect(classifyState([4, 4, 4, 4, 4, 4])).toBe('steady');
  });

  it('tiers by cumulative value and ignores negative figures', () => {
    const rows = [
      { outlet_id: 'big', month: '2026-01', units: 10, value: 600 },
      { outlet_id: 'mid', month: '2026-01', units: 5, value: 300 },
      { outlet_id: 'small', month: '2026-01', units: 1, value: 100 },
      { outlet_id: 'neg', month: '2026-01', units: -3, value: -50 },
    ];
    const { byOutlet } = buildMetrics(rows, ['big', 'mid', 'small', 'neg', 'idle']);
    expect(byOutlet.get('big')!.tier).toBe('A');
    expect(byOutlet.get('mid')!.tier).toBe('B');
    expect(byOutlet.get('small')!.tier).toBe('C');
    expect(byOutlet.get('neg')!.tier).toBe('N');
    expect(byOutlet.get('idle')!.state).toBe('never');
  });

  it('uses the latest six months it has', () => {
    const rows = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07'].map((month) => ({ outlet_id: 'x', month, units: 1, value: 10 }));
    expect(buildMetrics(rows, ['x']).months[0]).toBe('2026-02');
  });
});

describe('verification', () => {
  const outlet = { id: 'o', lat: 9.9252, lon: 78.1198 };
  const at = (dLat = 0, accuracyM = 20) => ({ lat: 9.9252 + dLat, lon: 78.1198, accuracyM });

  it('accepts the counter code over everything else', () => {
    expect(verifyCheckIn({ outlet, gps: null, codeMatched: true, otherPins: [] }).verification).toBe('counter_confirmed');
  });
  it('matches a clean reading at the pin', () => {
    expect(verifyCheckIn({ outlet, gps: at(), codeMatched: false, otherPins: [] }).verification).toBe('location_match');
  });
  it('refuses to guess between shops that share a wall', () => {
    const rival = { id: 'r', lat: 9.92522, lon: 78.1198 };
    expect(verifyCheckIn({ outlet, gps: at(), codeMatched: false, otherPins: [rival] }).verification).toBe('ambiguous');
  });
  it('flags a reading that is somewhere else', () => {
    expect(verifyCheckIn({ outlet, gps: at(0.02), codeMatched: false, otherPins: [] }).verification).toBe('away_from_pin');
    expect(verifyCheckIn({ outlet, gps: at(0.002), codeMatched: false, otherPins: [] }).verification).toBe('location_near');
  });
  it('does not over-claim from a poor reading, a missing pin, or no reading', () => {
    expect(verifyCheckIn({ outlet, gps: at(0, 400), codeMatched: false, otherPins: [] }).verification).toBe('location_near');
    expect(verifyCheckIn({ outlet: { id: 'o', lat: null, lon: null }, gps: at(), codeMatched: false, otherPins: [] }).verification).toBe('no_reference');
    expect(verifyCheckIn({ outlet, gps: null, codeMatched: false, otherPins: [] }).verification).toBe('self_reported');
  });
  it('groups grades into trust levels', () => {
    expect(trustOf('counter_confirmed')).toBe('strong');
    expect(trustOf('location_near')).toBe('partial');
    expect(trustOf('ambiguous')).toBe('weak');
  });
});

describe('suggestions', () => {
  const base = { status: 'Active', lastSeen: '2026-06-01', followUpDue: null, followUpText: null };
  const m = (units: number[], values = units.map((u) => u * 80_000)) => buildMetrics(units.flatMap((u, i) => [{ outlet_id: 'x', month: `2026-0${i + 1}`, units: u, value: values[i]! }]), ['x']).byOutlet.get('x')!;

  it('puts a due follow-up above any money-based score', () => {
    const f = scoreOutlet({ ...base, id: 'f', name: 'F', metrics: m([0, 0, 0, 0, 0, 0]), followUpDue: '2026-08-01', followUpText: 'display material' }, '2026-08-10')!;
    const big = scoreOutlet({ ...base, id: 'b', name: 'B', metrics: m([9, 9, 9, 9, 9, 0]) }, '2026-08-10')!;
    expect(f.score).toBeGreaterThan(big.score);
    expect(f.reason).toContain('display material');
  });
  it('ranks a valuable shop that went quiet above a steady small one, and explains why', () => {
    const quiet = { ...base, id: 'q', name: 'Q', metrics: m([8, 8, 8, 8, 8, 0]) };
    const steady = { ...base, id: 's', name: 'S', metrics: m([1, 1, 1, 1, 1, 1]) };
    const ranked = rankSuggestions([steady, quiet], '2026-08-10', 5);
    expect(ranked[0]!.outletId).toBe('q');
    expect(ranked[0]!.reason).toMatch(/Stopped ordering/);
  });
  it('leaves Hold shops out', () => {
    expect(rankSuggestions([{ ...base, id: 'h', name: 'H', status: 'Hold', metrics: m([8, 8, 8, 8, 8, 0]) }], '2026-08-10', 5)).toEqual([]);
  });
});

describe('pins and counter codes', () => {
  it('hashes and verifies a PIN', () => {
    const h = hashPin('4821');
    expect(verifyPin('4821', h)).toBe(true);
    expect(verifyPin('4822', h)).toBe(false);
    expect(h).not.toContain('4821');
  });
  it('compares codes ignoring case and spacing', () => {
    expect(codesMatch('k7q m29', 'K7QM29')).toBe(true);
    expect(codesMatch('K7QM28', 'K7QM29')).toBe(false);
  });
});

describe('checklists', () => {
  it('has five steps for every outlet type, in the same order', () => {
    for (const t of OUTLET_TYPES) {
      expect(CHECKLISTS[t].steps.map((s) => s.key)).toEqual([...STEP_KEYS]);
      expect(CHECKLISTS[t].steps.length).toBeLessThanOrEqual(5);
    }
  });
  it('differs by type', () => {
    const prompts = new Set(OUTLET_TYPES.map((t) => CHECKLISTS[t].steps[0]!.prompt));
    expect(prompts.size).toBe(OUTLET_TYPES.length);
  });
});
