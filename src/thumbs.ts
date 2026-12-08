import type { ThumbSize } from './config';
import type { Link, PictureSource } from './types';

const BATCH = 100;
const PARALLEL = 3;
const RETRY_MS = 5000;
// Do not hand out a link that is about to expire.
const MARGIN_MS = 60_000;

const WIDTH: Record<ThumbSize, number> = { '48x72': 48, '100x150': 100, '200x300': 200, '400x600': 400 };
const SIZES = (Object.keys(WIDTH) as ThumbSize[]).sort((a, b) => WIDTH[b] - WIDTH[a]);

/** Fetches thumbnail links in batches, for the pictures currently wanted only. */
export class ThumbLoader {
  private readonly links = new Map<string, Link>();
  private readonly pending = new Set<string>();
  private readonly failed = new Map<string, number>();
  private wanted: number[] = [];
  private size: ThumbSize = '200x300';
  private running = 0;

  constructor(
    private readonly source: PictureSource,
    private readonly onLinks: () => void,
  ) {}

  /** Best link already known: the smallest one that is sharp enough, else the largest. */
  best(id: number, size: ThumbSize): { url: string; sharp: boolean } | undefined {
    let fallback: string | undefined;
    let sharp: string | undefined;
    for (const candidate of SIZES) {
      const link = this.links.get(`${candidate}:${id}`);
      if (!link || link.expires - MARGIN_MS < Date.now()) continue;
      if (WIDTH[candidate] >= WIDTH[size]) sharp = link.url;
      else fallback ??= link.url;
    }
    const url = sharp ?? fallback;
    return url === undefined ? undefined : { url, sharp: sharp !== undefined };
  }

  /** Replaces the queue: whatever scrolled away is never requested. */
  want(ids: number[], size: ThumbSize): void {
    this.wanted = ids;
    this.size = size;
    this.pump();
  }

  forget(id: number): void {
    for (const size of SIZES) this.links.delete(`${size}:${id}`);
  }

  private pump(): void {
    while (this.running < PARALLEL) {
      const size = this.size;
      const now = Date.now();
      const batch: number[] = [];
      for (const id of this.wanted) {
        const key = `${size}:${id}`;
        if (this.pending.has(key) || (this.failed.get(key) ?? 0) > now || this.best(id, size)?.sharp) continue;
        batch.push(id);
        if (batch.length === BATCH) break;
      }
      if (batch.length === 0) return;
      void this.fetch(batch, size);
    }
  }

  private async fetch(ids: number[], size: ThumbSize): Promise<void> {
    this.running++;
    ids.forEach((id) => this.pending.add(`${size}:${id}`));
    let links = new Map<number, Link>();
    try {
      links = await this.source.thumbLinks(ids, size);
    } catch (error) {
      console.warn('thumbnail links failed', error);
      setTimeout(() => this.pump(), RETRY_MS + 100);
    }
    for (const id of ids) {
      const key = `${size}:${id}`;
      const link = links.get(id);
      this.pending.delete(key);
      if (link) this.links.set(key, link);
      else this.failed.set(key, Date.now() + RETRY_MS);
    }
    this.running--;
    if (links.size > 0) this.onLinks();
    this.pump();
  }
}
