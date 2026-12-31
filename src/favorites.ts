const KEY = 'galerie.favorites';

/** Favourite pictures. Kept on this phone only, apart from the index, which can be rebuilt at any time. */
export class Favorites {
  private readonly ids = new Set<number>(JSON.parse(localStorage.getItem(KEY) ?? '[]') as number[]);

  has(id: number): boolean {
    return this.ids.has(id);
  }

  toggle(id: number): void {
    if (!this.ids.delete(id)) this.ids.add(id);
    localStorage.setItem(KEY, JSON.stringify([...this.ids]));
    // Asks the browser not to evict the favourites when the phone runs out of space.
    void navigator.storage?.persist?.();
  }
}
