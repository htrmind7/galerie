import { DEFAULT_LEVEL, ZOOM_LEVELS } from './config';
import { button, el, icon } from './dom';
import { cellPosition, computeLayout, computePeriods, countLabel, GAP, groupAt, groupOf, HEADER, indexAt, type Layout } from './layout';
import { ThumbLoader } from './thumbs';
import { Timeline } from './timeline';
import type { Picture, PictureSource } from './types';

const LEVEL_KEY = 'galerie.level';
// Cumulated pinch factor needed to move by one level; resetting it gives the hysteresis.
const PINCH_STEP = 1.3;
// Above this speed (viewports per frame) no new thumbnail is requested.
const FAST_SCROLL = 0.5;

/** Virtualized grid: only the cells around the viewport exist in the DOM. */
export class Grid {
  readonly element = el('div', 'grid-screen');
  private readonly scroller = el('div', 'scroller');
  private readonly content = el('div', 'content');
  private readonly status = el('p', 'status');
  private readonly label = el('span', 'zoom-label');
  private readonly cells = new Map<number, HTMLButtonElement>();
  private readonly headers = new Map<number, HTMLHeadingElement>();
  private readonly thumbs: ThumbLoader;
  private readonly timeline = new Timeline((index) => this.jumpTo(index));
  private pictures: Picture[] = [];
  /** Groups hold the copies of one picture instead of a period. */
  private byCopies = false;
  private level = Number(localStorage.getItem(LEVEL_KEY) ?? DEFAULT_LEVEL);
  private layout: Layout = computeLayout([], 'day', 1, 1);
  private frame = 0;
  private lastTop = 0;
  private settle = 0;
  /** Last jump, valid until the grid scrolls away from it. */
  private jump: { index: number; top: number } | undefined;

  constructor(
    source: PictureSource,
    private readonly onOpen: (index: number) => void,
  ) {
    this.thumbs = new ThumbLoader(source, () => this.schedule());
    if (!ZOOM_LEVELS[this.level]) this.level = DEFAULT_LEVEL;

    const zoom = el('div', 'zoom');
    this.label.setAttribute('aria-live', 'polite');
    zoom.append(
      button('zoom-button', "Afficher plus d'images", icon('M5 12h14'), () => this.zoomBy(1)),
      this.label,
      button('zoom-button', "Afficher moins d'images, plus grandes", icon('M5 12h14M12 5v14'), () => this.zoomBy(-1)),
    );
    this.status.setAttribute('role', 'status');
    this.scroller.append(this.content);
    this.element.append(this.scroller, this.timeline.element, this.status, zoom);
    this.updateLabel();

    this.scroller.addEventListener('scroll', () => this.schedule(), { passive: true });
    this.content.addEventListener('click', (event) => {
      const cell = (event.target as HTMLElement).closest<HTMLElement>('.cell');
      if (cell) this.onOpen(Number(cell.dataset.index));
    });
    this.listenPinch();
    new ResizeObserver(() => this.relayout()).observe(this.scroller);
  }

  setStatus(text: string): void {
    this.status.textContent = text;
  }

  /** Newest first, or sets of copies. Keeps the picture at the top of the screen in place. */
  setPictures(pictures: Picture[], byCopies = false): void {
    const top = this.scroller.scrollTop;
    const index = top > HEADER ? indexAt(this.layout, 0, top + HEADER) : -1;
    const anchor = index < 0 ? undefined : this.pictures[index];
    const offset = anchor ? cellPosition(this.layout, groupOf(this.layout, index), index).y - top : 0;

    const hashes = new Map(this.pictures.map((p) => [p.id, p.hash]));
    for (const p of pictures) if (hashes.has(p.id) && hashes.get(p.id) !== p.hash) this.thumbs.forget(p.id);

    this.pictures = pictures;
    this.byCopies = byCopies;
    this.updateLabel();
    this.clearCells();
    this.computeLayout();
    this.timeline.setPeriods(byCopies ? [] : computePeriods(pictures));
    const moved = anchor ? pictures.findIndex((p) => p.id === anchor.id) : -1;
    if (moved >= 0) {
      this.scroller.scrollTop = cellPosition(this.layout, groupOf(this.layout, moved), moved).y - offset;
    }
    this.render();
  }

  /** Best thumbnail already known for a picture, to show it full screen without waiting. */
  thumbnail(id: number): string | undefined {
    return this.thumbs.best(id, '400x600')?.url;
  }

  /** Picture in the middle of the screen, unless the grid is at its top. */
  centerPicture(): Picture | undefined {
    const top = this.scroller.scrollTop;
    if (top <= HEADER) return undefined;
    return this.pictures[indexAt(this.layout, this.scroller.clientWidth / 2, top + this.scroller.clientHeight / 2)];
  }

  scrollToTop(): void {
    this.scroller.scrollTop = 0;
    this.render();
  }

  /** Scrolls only if the picture is not already on screen. */
  reveal(index: number): void {
    if (!this.pictures[index]) return;
    const { y } = cellPosition(this.layout, groupOf(this.layout, index), index);
    const view = this.scroller.clientHeight;
    const top = this.scroller.scrollTop;
    if (y < top || y + this.layout.cellHeight > top + view) {
      this.scroller.scrollTop = y - (view - this.layout.cellHeight) / 2;
    }
  }

  /** Puts the picture at the top of the screen, below its title when it opens a group. */
  private jumpTo(index: number): void {
    const group = groupOf(this.layout, index);
    this.scroller.scrollTop = index === group.start ? group.top : cellPosition(this.layout, group, index).y;
    // Read back: the browser rounds it, and stops at the end of the content.
    this.jump = { index, top: this.scroller.scrollTop };
    this.render();
  }

  private zoomBy(delta: number, x = this.scroller.clientWidth / 2, y = this.scroller.clientHeight / 2): void {
    const level = Math.min(ZOOM_LEVELS.length - 1, Math.max(0, this.level + delta));
    if (level === this.level) return;

    // Remember which picture is under the fingers, and where inside it.
    const contentY = this.scroller.scrollTop + y;
    const index = indexAt(this.layout, x, contentY);
    const oldWidth = this.layout.cellWidth;
    let ratio = 0;
    if (index >= 0) {
      const position = cellPosition(this.layout, groupOf(this.layout, index), index);
      ratio = Math.min(1, Math.max(0, (contentY - position.y) / this.layout.cellHeight));
    }

    this.level = level;
    localStorage.setItem(LEVEL_KEY, String(level));
    this.updateLabel();
    this.computeLayout();
    this.headers.forEach((header) => header.remove());
    this.headers.clear();

    if (index >= 0) {
      const position = cellPosition(this.layout, groupOf(this.layout, index), index);
      this.scroller.scrollTop = position.y + ratio * this.layout.cellHeight - y;
    }
    this.render();

    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.content.style.transformOrigin = `${x}px ${this.scroller.scrollTop + y}px`;
      this.content.animate(
        [{ transform: `scale(${oldWidth / this.layout.cellWidth})`, opacity: 0.6 }, { transform: 'none', opacity: 1 }],
        { duration: 180, easing: 'ease-out' },
      );
    }
  }

  // Touch events rather than "touch-action: none": one finger keeps native inertial scrolling.
  private listenPinch(): void {
    let start = 0;
    const distance = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

    this.scroller.addEventListener(
      'touchstart',
      (event) => {
        if (event.touches.length === 2) start = distance(event.touches);
      },
      { passive: true },
    );
    this.scroller.addEventListener(
      'touchmove',
      (event) => {
        if (event.touches.length !== 2 || start === 0) return;
        event.preventDefault();
        const now = distance(event.touches);
        const scale = now / start;
        if (scale < PINCH_STEP && scale > 1 / PINCH_STEP) return;
        const box = this.scroller.getBoundingClientRect();
        start = now;
        this.zoomBy(
          scale > 1 ? -1 : 1,
          (event.touches[0].clientX + event.touches[1].clientX) / 2 - box.left,
          (event.touches[0].clientY + event.touches[1].clientY) / 2 - box.top,
        );
      },
      { passive: false },
    );
    this.scroller.addEventListener('touchend', (event) => {
      if (event.touches.length < 2) start = 0;
    });
  }

  private updateLabel(): void {
    this.label.textContent = this.byCopies ? 'Taille' : ZOOM_LEVELS[this.level].label;
  }

  private computeLayout(): void {
    const { grouping, columns } = ZOOM_LEVELS[this.level];
    const width = this.scroller.clientWidth || window.innerWidth;
    this.layout = computeLayout(this.pictures, this.byCopies ? 'copies' : grouping, columns, width);
    this.jump = undefined;
    // Room at the bottom so that the floating controls never hide the last row.
    this.content.style.height = `${this.layout.height + 148}px`;
  }

  private relayout(): void {
    if (this.scroller.clientWidth === 0) return;
    this.computeLayout();
    this.headers.forEach((header) => header.remove());
    this.headers.clear();
    this.render();
  }

  private clearCells(): void {
    this.cells.forEach((cell) => this.drop(cell));
    this.cells.clear();
    this.headers.forEach((header) => header.remove());
    this.headers.clear();
  }

  private drop(cell: HTMLElement): void {
    cell.querySelector('img')?.removeAttribute('src'); // cancels a download in flight
    cell.remove();
  }

  private schedule(): void {
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
    });
  }

  private render(): void {
    const view = this.scroller.clientHeight;
    const top = this.scroller.scrollTop;
    const fast = Math.abs(top - this.lastTop) > view * FAST_SCROLL;
    this.lastTop = top;
    if (this.jump?.top !== top) this.jump = undefined;
    // End of the first row: right after a jump, its start may still belong to the previous period.
    const first = this.jump?.index ?? indexAt(this.layout, this.scroller.clientWidth, top + HEADER);
    if (first >= 0) this.timeline.setCurrent(first);
    // Dense levels already hold hundreds of cells per screen: keep a smaller margin.
    const margin = view * (this.layout.columns >= 10 ? 0.4 : 1);
    const from = top - margin;
    const to = top + view + margin;

    const { groups, columns, cellWidth, cellHeight } = this.layout;
    const size = ZOOM_LEVELS[this.level].thumbSize;
    const pitch = cellHeight + GAP;
    const liveCells = new Set<number>();
    const liveHeaders = new Set<number>();
    const visible: number[] = [];
    const nearby: number[] = [];

    for (let g = groups.length ? groupAt(this.layout, from) : 0; g < groups.length && groups[g].top < to; g++) {
      const group = groups[g];
      liveHeaders.add(g);
      if (!this.headers.has(g)) {
        const header = el('h2', 'group-title', group.label);
        header.append(' ', el('span', 'group-count', this.byCopies ? `${group.count} copies` : countLabel(group.count)));
        header.style.transform = `translateY(${group.top}px)`;
        this.headers.set(g, header);
        this.content.append(header);
      }
      const gridTop = group.top + HEADER;
      const firstRow = Math.max(0, Math.floor((from - gridTop) / pitch));
      const lastRow = Math.min(Math.ceil(group.count / columns) - 1, Math.floor((to - gridTop) / pitch));
      const end = group.start + Math.min(group.count, (lastRow + 1) * columns);

      for (let index = group.start + firstRow * columns; index < end; index++) {
        const picture = this.pictures[index];
        const { x, y } = cellPosition(this.layout, group, index);
        liveCells.add(index);
        let cell = this.cells.get(index);
        if (!cell) {
          cell = this.createCell(index);
          this.cells.set(index, cell);
          this.content.append(cell);
        }
        cell.style.width = `${cellWidth}px`;
        cell.style.height = `${cellHeight}px`;
        cell.style.transform = `translate(${x}px, ${y}px)`;

        (y + cellHeight > top && y < top + view ? visible : nearby).push(picture.id);
        // An already loaded thumbnail is kept as long as it is sharp enough: no reload on zoom out.
        const best = this.thumbs.best(picture.id, size);
        const image = cell.firstElementChild as HTMLImageElement;
        const loadedWidth = Number(image.dataset.width ?? 0);
        const wantedWidth = parseInt(size, 10);
        if (best && (!image.hasAttribute('src') || (best.sharp && loadedWidth < wantedWidth))) {
          image.src = best.url;
          image.dataset.width = String(best.sharp ? wantedWidth : 1);
        }
      }
    }

    for (const [index, cell] of this.cells) {
      if (liveCells.has(index)) continue;
      this.drop(cell);
      this.cells.delete(index);
    }
    for (const [g, header] of this.headers) {
      if (liveHeaders.has(g)) continue;
      header.remove();
      this.headers.delete(g);
    }

    clearTimeout(this.settle);
    if (fast) this.settle = window.setTimeout(() => this.render(), 120);
    else this.thumbs.want([...visible, ...nearby], size);
  }

  private createCell(index: number): HTMLButtonElement {
    const cell = el('button', 'cell');
    cell.type = 'button';
    cell.dataset.index = String(index);
    cell.setAttribute('aria-label', `Image ${index + 1}`);
    const image = el('img');
    image.alt = '';
    image.decoding = 'async';
    image.draggable = false;
    // An expired or broken link is forgotten, so that a fresh one gets requested.
    image.addEventListener('error', () => {
      if (!image.hasAttribute('src')) return;
      image.removeAttribute('src');
      delete image.dataset.width;
      this.thumbs.forget(this.pictures[index].id);
      setTimeout(() => this.schedule(), 3000);
    });
    cell.append(image);
    return cell;
  }
}
