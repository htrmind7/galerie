import type { Folder, Picture } from './types';

/** The root of the account. */
export const ROOT = 0;

const byName = new Intl.Collator('fr', { numeric: true }).compare;

/** Lower case without accents, to compare what is typed with folder names. */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

export class FolderTree {
  private readonly folders = new Map<number, Folder>();
  private readonly childrenOf = new Map<number, Folder[]>();

  constructor(folders: Folder[]) {
    for (const folder of [...folders].sort((a, b) => byName(a.name, b.name))) {
      this.folders.set(folder.id, folder);
      const siblings = this.childrenOf.get(folder.parent);
      if (siblings) siblings.push(folder);
      else this.childrenOf.set(folder.parent, [folder]);
    }
  }

  get(id: number): Folder | undefined {
    return this.folders.get(id);
  }

  all(): Folder[] {
    return [...this.folders.values()];
  }

  children(id: number): Folder[] {
    return this.childrenOf.get(id) ?? [];
  }

  /** Folders above this one, closest first, without the root. */
  ancestors(id: number): Folder[] {
    const above: Folder[] = [];
    let folder = this.get(this.get(id)?.parent ?? ROOT);
    while (folder) {
      above.push(folder);
      folder = this.get(folder.parent);
    }
    return above;
  }

  /** The folder and everything below it. The root stands for the files that are in no folder. */
  within(id: number): Set<number> {
    const ids = new Set([id]);
    if (id === ROOT) return ids;
    // A Set visits what is added while it is being walked.
    for (const current of ids) for (const child of this.children(current)) ids.add(child.id);
    return ids;
  }

  /** Pictures in each folder, those of its subfolders included. The root only counts its own. */
  counts(pictures: Picture[]): Map<number, number> {
    const own = new Map<number, number>();
    for (const { folder } of pictures) own.set(folder, (own.get(folder) ?? 0) + 1);
    const totals = new Map(own);
    for (const [id, count] of own) {
      for (const { id: above } of this.ancestors(id)) totals.set(above, (totals.get(above) ?? 0) + count);
    }
    return totals;
  }
}
