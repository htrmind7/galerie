import type { Grouping as DateGrouping } from './config';
import type { Picture } from './types';

export const GAP = 1;
export const HEADER = 46; // 20px + 18px line + 8px

/** By date, or by content: the copies of a picture then follow each other. */
export type Grouping = DateGrouping | 'copies';

export interface Group {
  label: string;
  /** Index of the first picture of the group. */
  start: number;
  count: number;
  top: number;
}

export interface Layout {
  groups: Group[];
  columns: number;
  cellWidth: number;
  cellHeight: number;
  height: number;
}

/** A year or a month of the timeline. */
export interface Period {
  label: string;
  /** Index of the first picture of the period. */
  start: number;
  count: number;
}

export interface YearPeriod extends Period {
  year: number;
  months: Period[];
}

const dayFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const dayYearFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const monthFormat = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });

const monthOnlyFormat = new Intl.DateTimeFormat('fr-FR', { month: 'long' });

export function countLabel(count: number): string {
  return `${count.toLocaleString('fr-FR')} ${count > 1 ? 'images' : 'image'}`;
}

function capitalize(text: string): string {
  return text[0].toUpperCase() + text.slice(1);
}

function groupKey(date: Date, grouping: DateGrouping): number {
  if (grouping === 'year') return date.getFullYear();
  const month = date.getFullYear() * 100 + date.getMonth();
  return grouping === 'month' ? month : month * 100 + date.getDate();
}

function groupLabel(date: Date, grouping: DateGrouping): string {
  if (grouping === 'year') return String(date.getFullYear());
  if (grouping === 'month') return capitalize(monthFormat.format(date));
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Aujourd'hui";
  if (date.toDateString() === yesterday.toDateString()) return 'Hier';
  return (date.getFullYear() === today.getFullYear() ? dayFormat : dayYearFormat).format(date);
}

/** `pictures` must be sorted by date, newest first, or come from findDuplicates to be grouped by copies. */
export function computeLayout(pictures: Picture[], grouping: Grouping, columns: number, width: number): Layout {
  const cellWidth = (width - (columns - 1) * GAP) / columns;
  const cellHeight = cellWidth * 1.5;
  const groups: Group[] = [];
  const date = new Date();
  let key: number | string = NaN;

  pictures.forEach((picture, index) => {
    date.setTime(picture.date * 1000);
    const next = grouping === 'copies' ? picture.hash : groupKey(date, grouping);
    if (next !== key) {
      key = next;
      groups.push({ label: groupLabel(date, grouping === 'copies' ? 'day' : grouping), start: index, count: 0, top: 0 });
    }
    groups[groups.length - 1].count++;
  });

  let top = 0;
  for (const group of groups) {
    group.top = top;
    top += HEADER + Math.ceil(group.count / columns) * (cellHeight + GAP);
  }
  return { groups, columns, cellWidth, cellHeight, height: top };
}

/** Years and their months, whatever the zoom level. `pictures` must be sorted by date, newest first. */
export function computePeriods(pictures: Picture[]): YearPeriod[] {
  const years: YearPeriod[] = [];
  const date = new Date();
  let key = NaN;

  pictures.forEach((picture, start) => {
    date.setTime(picture.date * 1000);
    const next = groupKey(date, 'month');
    if (next !== key) {
      key = next;
      const year = date.getFullYear();
      if (years.at(-1)?.year !== year) years.push({ year, label: String(year), start, count: 0, months: [] });
      years[years.length - 1].months.push({ label: capitalize(monthOnlyFormat.format(date)), start, count: 0 });
    }
    const current = years[years.length - 1];
    current.count++;
    current.months[current.months.length - 1].count++;
  });
  return years;
}

export function cellPosition(layout: Layout, group: Group, index: number): { x: number; y: number } {
  const offset = index - group.start;
  return {
    x: (offset % layout.columns) * (layout.cellWidth + GAP),
    y: group.top + HEADER + Math.floor(offset / layout.columns) * (layout.cellHeight + GAP),
  };
}

/** Last group matching `before`, in a list where all matches come first. */
function lastGroup(groups: Group[], before: (group: Group) => boolean): number {
  let low = 0;
  let high = groups.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (before(groups[middle])) low = middle;
    else high = middle - 1;
  }
  return low;
}

export function groupAt(layout: Layout, y: number): number {
  return lastGroup(layout.groups, (g) => g.top <= y);
}

export function groupOf(layout: Layout, index: number): Group {
  return layout.groups[lastGroup(layout.groups, (g) => g.start <= index)];
}

/** Picture closest to a point of the content, or -1 if there is none. */
export function indexAt(layout: Layout, x: number, y: number): number {
  if (layout.groups.length === 0) return -1;
  const group = layout.groups[groupAt(layout, y)];
  const rows = Math.ceil(group.count / layout.columns);
  const row = Math.min(rows - 1, Math.max(0, Math.floor((y - group.top - HEADER) / (layout.cellHeight + GAP))));
  const column = Math.min(layout.columns - 1, Math.max(0, Math.floor(x / (layout.cellWidth + GAP))));
  return group.start + Math.min(group.count - 1, row * layout.columns + column);
}
