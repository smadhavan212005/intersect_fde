/**
 * Regions group the twelve BDM territories (one town each) so the sign-in screen can narrow people and
 * shops down in two steps. This grouping is a first guess from the map. Edit it here and nothing else moves.
 */
export interface Region {
  id: string;
  name: string;
  towns: string[];
}

export const REGIONS: Region[] = [
  { id: 'north', name: 'North', towns: ['Chennai', 'Vellore'] },
  { id: 'west', name: 'West', towns: ['Coimbatore', 'Tirupur', 'Erode', 'Salem'] },
  { id: 'central', name: 'Central', towns: ['Karur', 'Trichy', 'Thanjavur', 'Dindigul'] },
  { id: 'south', name: 'South', towns: ['Madurai', 'Tirunelveli'] },
];

export const regionById = (id: string) => REGIONS.find((r) => r.id === id);
export const regionOfTown = (town: string) => REGIONS.find((r) => r.towns.includes(town));
