import { button, el, icon } from './dom';
import type { Picture, PictureSource } from './types';

const MAX_SCALE = 8;
const SWIPE_PX = 60;

/** Full screen picture: pinch to zoom, swipe to the neighbours, download. */
export class Viewer {
  private readonly element = el('div', 'viewer');
  private readonly image = el('img', 'viewer-image');
  private readonly status = el('p', 'viewer-status');
  private request = 0;
  private pictures: Picture[] = [];
  private index = 0;
  private scale = 1;
  private x = 0;
  private y = 0;

  constructor(
    private readonly source: PictureSource,
    private readonly onClose: (index: number) => void,
  ) {
    this.image.alt = 'Image plein écran, zoomable au pincement';
    this.image.draggable = false;
    const download = button('download', 'Télécharger', icon('M12 4v11m0 0-4-4m4 4 4-4M5 20h14'), () => {
      void this.download();
    });
    download.append('Télécharger');
    this.element.append(
      this.image,
      this.status,
      button('close', 'Fermer', icon('M6 6l12 12M18 6 6 18'), () => history.back()),
      download,
    );
    this.element.hidden = true;
    document.body.append(this.element);
    this.listenGestures();

    // The Android back button closes the picture instead of leaving the app.
    window.addEventListener('popstate', () => this.close());
    window.addEventListener('keydown', (event) => {
      if (this.element.hidden) return;
      if (event.key === 'Escape') history.back();
      if (event.key === 'ArrowLeft') this.step(-1);
      if (event.key === 'ArrowRight') this.step(1);
    });
  }

  open(pictures: Picture[], index: number): void {
    this.pictures = pictures;
    this.element.hidden = false;
    history.pushState({ viewer: true }, '');
    void this.show(index);
  }

  private close(): void {
    if (this.element.hidden) return;
    this.element.hidden = true;
    this.image.removeAttribute('src');
    this.onClose(this.index);
  }

  private step(delta: number): void {
    const next = this.index + delta;
    if (next >= 0 && next < this.pictures.length) void this.show(next);
  }

  /** Shows the thumbnail at once, then swaps in the original when it has arrived. */
  private async show(index: number): Promise<void> {
    const request = ++this.request;
    const current = (): boolean => request === this.request && !this.element.hidden;
    const { id, type } = this.pictures[index];
    let loaded = false;
    this.index = index;
    this.reset();
    this.image.removeAttribute('src');
    this.status.textContent = 'Chargement…';

    void this.source
      .thumbLinks([id], '400x600')
      .then((links) => {
        const preview = links.get(id);
        if (preview && current() && !loaded) this.image.src = preview.url;
      })
      .catch((error: unknown) => console.warn('preview link failed', error));

    try {
      const link = await this.source.fileLink(id, false);
      if (!current()) return;
      const original = new Image();
      original.onload = () => {
        if (!current()) return;
        loaded = true;
        this.image.src = link.url;
        this.status.textContent = '';
      };
      original.onerror = () => {
        if (!current()) return;
        const host = URL.canParse(link.url) ? new URL(link.url).host : 'local';
        this.status.textContent = `Image illisible (${type}, ${host}).`;
      };
      original.src = link.url;
    } catch (error) {
      console.warn('file link failed', error);
      if (current()) this.status.textContent = `Lien refusé (${error instanceof Error ? error.message : error}).`;
    }
  }

  private async download(): Promise<void> {
    try {
      const link = await this.source.fileLink(this.pictures[this.index].id, true);
      const anchor = el('a');
      anchor.href = link.url;
      anchor.download = '';
      anchor.rel = 'noreferrer';
      anchor.click();
    } catch (error) {
      console.warn('download failed', error);
    }
  }

  private reset(): void {
    this.scale = 1;
    this.x = 0;
    this.y = 0;
    this.apply();
  }

  private apply(): void {
    const maxX = (this.element.clientWidth * (this.scale - 1)) / 2;
    const maxY = (this.element.clientHeight * (this.scale - 1)) / 2;
    this.x = Math.min(maxX, Math.max(-maxX, this.x));
    this.y = Math.min(maxY, Math.max(-maxY, this.y));
    this.image.style.transform = `translate(${this.x}px, ${this.y}px) scale(${this.scale})`;
  }

  private listenGestures(): void {
    const pointers = new Map<number, { x: number; y: number }>();
    let swipe = 0;
    let pinched = false;

    this.element.addEventListener('pointerdown', (event) => {
      if ((event.target as HTMLElement).closest('button')) return;
      if (pointers.size === 0) {
        swipe = 0;
        pinched = false;
      }
      this.element.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    });

    this.element.addEventListener('pointermove', (event) => {
      const previous = pointers.get(event.pointerId);
      if (!previous) return;
      const current = { x: event.clientX, y: event.clientY };
      pointers.set(event.pointerId, current);

      if (pointers.size === 2) {
        pinched = true;
        const [other] = [...pointers].filter(([id]) => id !== event.pointerId).map(([, p]) => p);
        const before = Math.hypot(previous.x - other.x, previous.y - other.y);
        const after = Math.hypot(current.x - other.x, current.y - other.y);
        const scale = Math.min(MAX_SCALE, Math.max(1, this.scale * (after / (before || after))));
        // Keep the point between the two fingers still.
        const cx = (current.x + other.x) / 2 - this.element.clientWidth / 2;
        const cy = (current.y + other.y) / 2 - this.element.clientHeight / 2;
        const factor = scale / this.scale;
        this.x = cx - (cx - this.x) * factor + (current.x - previous.x) / 2;
        this.y = cy - (cy - this.y) * factor + (current.y - previous.y) / 2;
        this.scale = scale;
        this.apply();
      } else if (this.scale > 1) {
        this.x += current.x - previous.x;
        this.y += current.y - previous.y;
        this.apply();
      } else if (!pinched) {
        swipe += current.x - previous.x;
        this.image.style.transform = `translateX(${swipe}px)`;
      }
    });

    const release = (event: PointerEvent) => {
      if (!pointers.delete(event.pointerId) || pointers.size > 0 || this.scale > 1) return;
      this.apply();
      if (event.type === 'pointerup' && !pinched && Math.abs(swipe) > SWIPE_PX) this.step(swipe > 0 ? -1 : 1);
    };
    this.element.addEventListener('pointerup', release);
    this.element.addEventListener('pointercancel', release);
  }
}
