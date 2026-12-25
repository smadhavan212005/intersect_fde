/**
 * How sure are we that the BDM was at this counter?
 *
 * We never claim proof. A phone reading can be wrong, a shop pin can be wrong,
 * and three shops can share a wall. So the result is an honest grade of the
 * evidence, and the rules are written down here so they can be argued with.
 */
import { distanceM } from './geo.js';
import type { Verification } from '../../../shared/types.js';

export type { Trust, Verification } from '../../../shared/types.js';
export { trustOf } from '../../../shared/trust.js';

export const MATCH_RADIUS_M = 100;
export const NEAR_RADIUS_M = 300;
/** Readings worse than this are treated as no better than a town-level guess. */
export const MAX_USEFUL_ACCURACY_M = 100;
/** Shops whose pins are this close cannot be told apart by phone location alone. */
export const CROWDED_RADIUS_M = 50;
/** Floor for the zone in which another shop counts as "just as close". */
export const AMBIGUITY_FLOOR_M = 40;

export interface Gps {
  lat: number;
  lon: number;
  accuracyM: number;
}

export interface NearbyPin {
  id: string;
  lat: number;
  lon: number;
}

export interface VerificationInput {
  outlet: { id: string; lat: number | null; lon: number | null };
  gps: Gps | null;
  codeMatched: boolean;
  /** Other shops' pins near the outlet. Only used for the ambiguity check. */
  otherPins: NearbyPin[];
}

export interface VerificationResult {
  verification: Verification;
  distanceM: number | null;
}

export function verifyCheckIn(input: VerificationInput): VerificationResult {
  const { outlet, gps, codeMatched, otherPins } = input;
  const dist = gps && outlet.lat != null && outlet.lon != null ? Math.round(distanceM(gps.lat, gps.lon, outlet.lat, outlet.lon)) : null;

  if (codeMatched) return { verification: 'counter_confirmed', distanceM: dist };
  if (!gps) return { verification: 'self_reported', distanceM: null };
  if (dist === null) return { verification: 'no_reference', distanceM: null };

  if (gps.accuracyM > MAX_USEFUL_ACCURACY_M) {
    // Too imprecise to say anything beyond "same part of town".
    return { verification: dist <= NEAR_RADIUS_M ? 'location_near' : 'away_from_pin', distanceM: dist };
  }
  if (dist > NEAR_RADIUS_M) return { verification: 'away_from_pin', distanceM: dist };
  if (dist > MATCH_RADIUS_M) return { verification: 'location_near', distanceM: dist };

  const zone = Math.max(AMBIGUITY_FLOOR_M, gps.accuracyM);
  const rival = otherPins.some((p) => distanceM(gps.lat, gps.lon, p.lat, p.lon) <= zone);
  return { verification: rival ? 'ambiguous' : 'location_match', distanceM: dist };
}
