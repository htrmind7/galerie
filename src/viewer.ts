import { button, el, icon } from './dom';
import type { Favorites } from './favorites';
import { HEART_ICON } from './filter';
import { LargeImages } from './preload';
import type { Picture, PictureSource } from './types';

const MAX_SCALE = 8;
const PREVIEW_SIZE = '400x600';
const SWIPE_PX = 60;

interface ViewerOptions {
  favorites: Favorites;
  /** Thumbnail already loaded by the grid, if any. */
  preview: (id: number) => string | undefined;
  onFolder: (picture: Picture, folderName: string) => void;
  onClose: (picture: Picture) => void;
}

/** Full screen picture: pinch to zoom, swipe to the neighbours. */
export class Viewer {
  private readonly element = el('div', 'viewer');
  private readonly image = el('img', 'viewer-image');
  private readonly status = el('p', 'viewer-status');
  /** Where the picture is stored. A tap shows its folder. */
  private readonly path = el('button', 'viewer-path');
  private readonly heart: HTMLButtonElement;
  private readonly large: LargeImages;
  private readonly favorites: Favorites;
  private readonly preview: ViewerOptions['preview'];
  private readonly onClose: ViewerOptions['onClose'];
  private folderName = '';
  private request = 0;
  private pictures: Picture[] = [];
  private index = 0;
  private scale = 1;
  private x = 0;
  private y = 0;

  constructor(
    private readonly source: PictureSource,
    { favorites, preview, onFolder, onClose }: ViewerOptions,
  ) {
    this.favorites = favorites;
    this.preview = preview;
    this.onClose = onClose;
    this.large = new LargeImages(source);
    this.path.type = 'button';
    this.path.addEventListener('click', () => onFolder(this.pictures[this.index], this.folderName));
    this.heart = button('heart', 'Favori', icon(HEART_ICON), () => {
      this.favorites.toggle(this.pictures[this.index].id);
      this.updateFavorite();
    });
    this.image.alt = 'Image plein écran, zoomable au pincement';
    this.image.draggable = false;
    this.element.append(
      this.image,
      this.status,
      this.path,
      button('close', 'Fermer', icon('M6 6l12 12M18 6 6 18'), () => history.back()),
      this.heart,
    );
    this.element.hidden = true;
    document.body.append(this.element);
    this.listenGestures();

    window.addEventListener('keydown', (event) => {
      if (this.element.hidden) return;
      if (event.key === 'Escape') history.back();
      if (event.key === 'ArrowLeft') this.step(-1);
      if (event.key === 'ArrowRight') this.step(1);
    });
  }

  /** Picture on screen, if the viewer is open. */
  get current(): Picture | undefined {
    return this.element.hidden ? undefined : this.pictures[this.index];
  }

  open(pictures: Picture[], index: number): void {
    this.pictures = pictures;
    this.element.hidden = false;
    void this.show(index, 1);
  }

  close(): void {
    if (this.element.hidden) return;
    this.element.hidden = true;
    this.image.removeAttribute('src');
    this.large.keep([]);
    this.onClose(this.pictures[this.index]);
  }

  private step(delta: number): void {
    const next = this.index + delta;
    if (next >= 0 && next < this.pictures.length) void this.show(next, delta);
  }

  /** Shows the picture at once if it was preloaded, else a thumbnail until the large one has arrived. */
  private async show(index: number, direction: number): Promise<void> {
    const request = ++this.request;
    const current = (): boolean => request === this.request && !this.element.hidden;
    const picture = this.pictures[index];
    const { id } = picture;
    this.index = index;
    this.reset();
    this.updateFavorite();
    this.path.hidden = true;

    void this.source
      .location(id)
      .then(({ folder, name }) => {
        if (!current()) return;
        this.folderName = folder.slice(folder.lastIndexOf('/') + 1);
        this.path.textContent = `${folder}\n${name}`;
        this.path.setAttribute('aria-label', `${folder}, ${name} : voir ce dossier`);
        this.path.hidden = false;
      })
      .catch((error: unknown) => console.warn('location failed', error));

    // In the direction of the swipe first.
    const neighbours = [index + direction, index - direction, index + 2 * direction]
      .map((i) => this.pictures[i]?.id)
      .filter((neighbour) => neighbour !== undefined);
    this.large.keep([id, ...neighbours]);

    const ready = this.large.ready(id);
    if (ready) {
      this.image.src = ready;
      this.status.textContent = '';
    } else {
      this.status.textContent = 'Chargement…';
      this.showPreview(id, () => current() && !this.large.ready(id));
      try {
        const url = await this.large.load(id);
        if (!current()) return;
        this.image.src = url;
        this.status.textContent = '';
      } catch (error) {
        if (!current()) return;
        console.warn('large thumbnail failed', error);
        this.status.textContent = `Image indisponible (${error instanceof Error ? error.message : String(error)}).`;
      }
    }
    // Only now, so that the neighbours never slow down the picture on screen.
    for (const neighbour of neighbours) {
      this.large.load(neighbour).catch((error: unknown) => console.warn('preload failed', error));
    }
  }

  private showPreview(id: number, wanted: () => boolean): void {
    const known = this.preview(id);
    if (known) {
      this.image.src = known;
      return;
    }
    this.image.removeAttribute('src');
    void this.source
      .thumbLinks([id], PREVIEW_SIZE)
      .then((links) => {
        const link = links.get(id);
        if (link && wanted()) this.image.src = link.url;
      })
      .catch((error: unknown) => console.warn('preview link failed', error));
  }

  private updateFavorite(): void {
    this.heart.setAttribute('aria-pressed', String(this.favorites.has(this.pictures[this.index].id)));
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
