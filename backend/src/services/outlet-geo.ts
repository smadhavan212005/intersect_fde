import type { Db } from '../../../database/index.js';
import { CROWDED_RADIUS_M, type NearbyPin } from '../domain/verification.js';
import { distanceM, neighbourMap } from '../domain/geo.js';

export interface NeighbourRef {
  id: string;
  distanceM: number;
}

const ownerKey = (s: string | null) => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Recomputes which records sit within CROWDED_RADIUS_M of each other, and splits them in two:
 *  - neighbours: different owners. Genuinely different counters that phone location cannot tell apart.
 *  - twins: the same owner at the same spot. Almost always one shop entered twice, or a branch in the
 *    same premises. They are one counter, so they never make a check-in ambiguous; they are a
 *    data-quality problem for the manager to merge.
 * Call after any pin change.
 */
export function recomputeNeighbours(db: Db): void {
  const pins = db.prepare('SELECT id, lat, lon, owner_name FROM outlets WHERE lat IS NOT NULL AND lon IS NOT NULL').all() as { id: string; lat: number; lon: number; owner_name: string | null }[];
  const owner = new Map(pins.map((p) => [p.id, ownerKey(p.owner_name)]));
  const map = neighbourMap(pins, CROWDED_RADIUS_M);
  const update = db.prepare('UPDATE outlets SET neighbours_json = ?, twins_json = ? WHERE id = ?');
  db.transaction(() => {
    db.prepare("UPDATE outlets SET neighbours_json = '[]', twins_json = '[]'").run();
    for (const [id, list] of map) {
      if (!list.length) continue;
      const mine = owner.get(id);
      const twins = list.filter((n) => mine && owner.get(n.id) === mine);
      const others = list.filter((n) => !twins.includes(n));
      update.run(JSON.stringify(others), JSON.stringify(twins), id);
    }
  })();
}

/** Other shops' pins within `radiusM` of a point, for the "which shop am I in" check. */
export function pinsNear(db: Db, lat: number, lon: number, radiusM: number, excludeId: string): NearbyPin[] {
  const dLat = radiusM / 111_000;
  const dLon = radiusM / (111_000 * Math.cos((lat * Math.PI) / 180));
  const rows = db
    .prepare('SELECT id, lat, lon FROM outlets WHERE id != ? AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?')
    .all(excludeId, lat - dLat, lat + dLat, lon - dLon, lon + dLon) as NearbyPin[];
  return rows.filter((r) => distanceM(lat, lon, r.lat, r.lon) <= radiusM);
}
