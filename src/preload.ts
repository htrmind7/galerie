import type { PictureSource } from './types';

// pCloud refuses original file links to web apps: the largest thumbnail is the best we can show.
const LARGE_SIZE = '1024x1024';

interface Entry {
  image: HTMLImageElement;
  loading: Promise<string>;
  /** Set once the picture is downloaded and decoded. */
  url?: string;
}

/** Large pictures held in memory: the one on screen and its neighbours. */
export class LargeImages {
  private readonly entries = new Map<number, Entry>();

  constructor(private readonly source: PictureSource) {}

  /** URL of a picture that can be displayed without waiting. */
  ready(id: number): string | undefined {
    return this.entries.get(id)?.url;
  }

  load(id: number): Promise<string> {
    const known = this.entries.get(id);
    if (known) return known.loading;
    const image = new Image();
    const entry: Entry = { image, loading: this.fetch(id, image) };
    this.entries.set(id, entry);
    entry.loading.then(
      (url) => (entry.url = url),
      () => {
        // Forgotten, so that the next attempt starts afresh.
        if (this.entries.get(id) === entry) this.entries.delete(id);
      },
    );
    return entry.loading;
  }

  /** Drops the other pictures, along with their downloads in flight. */
  keep(ids: number[]): void {
    for (const [id, { image }] of this.entries) {
      if (ids.includes(id)) continue;
      this.entries.delete(id);
      image.removeAttribute('src');
    }
  }

  private async fetch(id: number, image: HTMLImageElement): Promise<string> {
    const link = (await this.source.thumbLinks([id], LARGE_SIZE)).get(id);
    if (!link) throw new Error('vignette refusée');
    if (this.entries.get(id)?.image !== image) throw new Error('abandonnée');
    image.src = link.url;
    await image.decode().catch(() => {
      throw new Error('chargement impossible');
    });
    return link.url;
  }
}
