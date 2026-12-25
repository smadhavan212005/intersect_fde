const R = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in metres. Good to well under 1% at city scale. */
export function distanceM(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const dLat = rad(bLat - aLat);
  const dLon = rad(bLon - aLon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface Pin {
  id: string;
  lat: number;
  lon: number;
}

/** True when the coordinates are a plausible point in Tamil Nadu and its edges. */
export function inTamilNaduBounds(lat: number, lon: number): boolean {
  return lat >= 7.9 && lat <= 13.7 && lon >= 76.1 && lon <= 80.5;
}

/**
 * For every pin, the other pins within `radiusM`. Sorted by longitude so the
 * scan stays near-linear for a few thousand outlets.
 */
export function neighbourMap(pins: Pin[], radiusM: number): Map<string, { id: string; distanceM: number }[]> {
  const sorted = [...pins].sort((a, b) => a.lon - b.lon);
  const out = new Map<string, { id: string; distanceM: number }[]>();
  for (const p of pins) out.set(p.id, []);
  // 1 degree of longitude is at least ~100 km at these latitudes; pad generously.
  const lonSpan = (radiusM / 100_000) * 1.2;
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i]!;
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j]!;
      if (b.lon - a.lon > lonSpan) break;
      const d = distanceM(a.lat, a.lon, b.lat, b.lon);
      if (d <= radiusM) {
        out.get(a.id)!.push({ id: b.id, distanceM: Math.round(d) });
        out.get(b.id)!.push({ id: a.id, distanceM: Math.round(d) });
      }
    }
  }
  for (const list of out.values()) list.sort((x, y) => x.distanceM - y.distanceM);
  return out;
}

/** Greedy nearest-neighbour ordering starting from the first stop. */
export function nearestRoute<T extends { lat: number | null; lon: number | null }>(stops: T[]): T[] {
  if (stops.length < 3) return stops;
  const withPin = stops.filter((s) => s.lat != null && s.lon != null);
  const noPin = stops.filter((s) => s.lat == null || s.lon == null);
  if (withPin.length < 3) return stops;
  const remaining = [...withPin];
  const route: T[] = [remaining.shift()!];
  while (remaining.length) {
    const last = route[route.length - 1]!;
    let best = 0;
    let bestD = Infinity;
    remaining.forEach((s, i) => {
      const d = distanceM(last.lat!, last.lon!, s.lat!, s.lon!);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    route.push(remaining.splice(best, 1)[0]!);
  }
  return [...route, ...noPin];
}
