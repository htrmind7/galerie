// pCloud application id. Public by design in the OAuth2 "token" flow: there is no secret.
export const CLIENT_ID = 'dTYMHChldmL';

// Some files carry corrupted timestamps (e.g. year 30828).
const OLDEST_PLAUSIBLE = Date.UTC(2000, 0, 1) / 1000;
const CLOCK_SKEW = 24 * 3600;

// The single place that decides which date groups and sorts the pictures.
// uploaded is the server time of the pCloud event, used when the file dates are unusable.
export function pictureDate(meta: { created: number; modified: number }, uploaded: number): number {
  const latest = Date.now() / 1000 + CLOCK_SKEW;
  const plausible = (date: number): boolean => date >= OLDEST_PLAUSIBLE && date <= latest;
  return [meta.created, meta.modified].find(plausible) ?? uploaded;
}

export type Grouping = 'day' | 'month' | 'year';

export interface ZoomLevel {
  columns: number;
  grouping: Grouping;
  label: string;
  thumbSize: ThumbSize;
}

// Accepted by getthumbslinks: width 16-2048, height 16-1024, divisible by 4 or 5.
export type ThumbSize = '48x72' | '100x150' | '200x300' | '400x600';

export const ZOOM_LEVELS: readonly ZoomLevel[] = [
  { columns: 2, grouping: 'day', label: 'Jours', thumbSize: '400x600' },
  { columns: 3, grouping: 'day', label: 'Jours', thumbSize: '400x600' },
  { columns: 5, grouping: 'day', label: 'Jours', thumbSize: '200x300' },
  { columns: 8, grouping: 'day', label: 'Jours', thumbSize: '200x300' },
  { columns: 10, grouping: 'month', label: 'Mois', thumbSize: '100x150' },
  { columns: 16, grouping: 'month', label: 'Mois', thumbSize: '100x150' },
  { columns: 22, grouping: 'year', label: 'Années', thumbSize: '48x72' },
];

export const DEFAULT_LEVEL = 2;
