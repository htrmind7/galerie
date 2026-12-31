import { button, el, icon } from './dom';
import { countLabel, type Period, type YearPeriod } from './layout';

interface YearRow {
  period: YearPeriod;
  item: HTMLElement;
  jump: HTMLButtonElement;
  toggle: HTMLButtonElement;
  months: HTMLElement;
  monthJumps: HTMLButtonElement[];
}

/** Collapsible panel on the right: years, their months, and how many pictures each one holds. */
export class Timeline {
  readonly element = el('nav', 'timeline');
  private readonly list = el('ul', 'timeline-list');
  private readonly toggle: HTMLButtonElement;
  private rows: YearRow[] = [];
  private currentYear = NaN;
  private expandedYear = NaN;
  private marked: HTMLButtonElement | undefined;

  constructor(private readonly onJump: (index: number) => void) {
    this.element.setAttribute('aria-label', 'Années et mois');
    this.toggle = button('timeline-toggle', 'Aller à une date', icon('M4 6h16v14H4zM4 10h16M8 3v4M16 3v4'), () =>
      this.setOpen(!this.element.classList.contains('open')),
    );
    this.element.append(this.toggle, this.list);
    this.element.hidden = true;
    this.setOpen(false);
  }

  setPeriods(years: YearPeriod[]): void {
    this.element.hidden = years.length === 0;
    this.rows = years.map((period) => this.createYear(period));
    this.list.replaceChildren(...this.rows.map((row) => row.item));
    this.expand(this.expandedYear);
  }

  /** Marks the period of a picture. Its year unfolds when it is not the one already marked. */
  setCurrent(index: number): void {
    const row = this.rows.filter(({ period }) => period.start <= index).at(-1);
    if (!row) return;
    if (row.period.year !== this.currentYear) {
      this.currentYear = row.period.year;
      this.expand(this.currentYear);
    }
    const month = row.monthJumps[row.period.months.filter(({ start }) => start <= index).length - 1];
    if (month === this.marked) return;
    for (const other of this.rows) {
      for (const jump of [other.jump, ...other.monthJumps]) jump.removeAttribute('aria-current');
    }
    row.jump.setAttribute('aria-current', 'true');
    month.setAttribute('aria-current', 'true');
    this.marked = month;
    this.showCurrent();
  }

  private setOpen(open: boolean): void {
    this.list.hidden = !open;
    this.element.classList.toggle('open', open);
    this.toggle.setAttribute('aria-expanded', String(open));
    if (open) {
      this.expand(this.currentYear);
      this.showCurrent();
    }
  }

  private showCurrent(): void {
    const row = this.rows.find(({ period }) => period.year === this.currentYear);
    (row?.months.hidden ? row.jump : this.marked)?.scrollIntoView({ block: 'nearest' });
  }

  private expand(year: number): void {
    this.expandedYear = year;
    for (const { period, months, toggle } of this.rows) {
      const expanded = period.year === year;
      months.hidden = !expanded;
      toggle.setAttribute('aria-expanded', String(expanded));
    }
  }

  private createYear(period: YearPeriod): YearRow {
    const { year } = period;
    const item = el('li');
    const line = el('div', 'timeline-year');
    const months = el('ul', 'timeline-months');
    const jump = this.createJump(period, () => this.expand(year));
    const toggle = button('timeline-fold', `Mois de ${year}`, icon('M6 9l6 6 6-6'), () =>
      this.expand(this.expandedYear === year ? NaN : year),
    );
    const monthJumps = period.months.map((month) => this.createJump(month));
    for (const monthJump of monthJumps) {
      const monthItem = el('li');
      monthItem.append(monthJump);
      months.append(monthItem);
    }
    line.append(jump, toggle);
    item.append(line, months);
    return { period, item, jump, toggle, months, monthJumps };
  }

  private createJump({ label, start, count }: Period, before?: () => void): HTMLButtonElement {
    const jump = el('button', 'timeline-jump');
    jump.type = 'button';
    jump.setAttribute('aria-label', `${label}, ${countLabel(count)}`);
    jump.append(el('span', '', label), el('span', 'timeline-count', count.toLocaleString('fr-FR')));
    jump.addEventListener('click', () => {
      before?.();
      this.onJump(start);
    });
    return jump;
  }
}
