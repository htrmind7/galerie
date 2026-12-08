import type { Grouping } from './config';
import type { Picture } from './types';

export const GAP = 1;
export const HEADER = 46; // 20px + 18px line + 8px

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

const dayFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const dayYearFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const monthFormat = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });

function groupKey(date: Date, grouping: Grouping): number {
  if (grouping === 'year') return date.getFullYear();
  const month = date.getFullYear() * 100 + date.getMonth();
  return grouping === 'month' ? month : month * 100 + date.getDate();
}

function groupLabel(date: Date, grouping: Grouping): string {
  if (grouping === 'year') return String(date.getFullYear());
  if (grouping === 'month') {
    const label = monthFormat.format(date);
    return label[0].toUpperCase() + label.slice(1);
  }
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Aujourd'hui";
  if (date.toDateString() === yesterday.toDateString()) return 'Hier';
  return (date.getFullYear() === today.getFullYear() ? dayFormat : dayYearFormat).format(date);
}

/** `pictures` must be sorted by date, newest first. */
export function computeLayout(pictures: Picture[], grouping: Grouping, columns: number, width: number): Layout {
  const cellWidth = (width - (columns - 1) * GAP) / columns;
  const cellHeight = cellWidth * 1.5;
  const groups: Group[] = [];
  const date = new Date();
  let key = NaN;

  pictures.forEach((picture, index) => {
    date.setTime(picture.date * 1000);
    const next = groupKey(date, grouping);
    if (next !== key) {
      key = next;
      groups.push({ label: groupLabel(date, grouping), start: index, count: 0, top: 0 });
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
