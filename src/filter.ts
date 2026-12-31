import { button, el, icon } from './dom';
import { type FolderTree, normalize, ROOT } from './folders';
import { countLabel } from './layout';
import type { Folder, Picture } from './types';

export type Filter = { kind: 'favorites' } | { kind: 'duplicates' } | { kind: 'folder'; id: number; name: string; ids: Set<number> };

export const FOLDER_ICON = 'M3 6h6l2 2h10v11H3z';
export const HEART_ICON =
  'M12 20.5 4.6 13a4.9 4.9 0 0 1 0-6.9 4.9 4.9 0 0 1 6.9 0l.5.5.5-.5a4.9 4.9 0 0 1 6.9 0 4.9 4.9 0 0 1 0 6.9z';
export const ROOT_NAME = 'Hors dossier';

export function filterName(filter: Filter): string {
  if (filter.kind === 'folder') return filter.name;
  return filter.kind === 'favorites' ? 'Favoris' : 'Doublons';
}

const MAX_RESULTS = 100;

export function folderFilter(tree: FolderTree | undefined, id: number, name: string): Filter {
  return { kind: 'folder', id, name, ids: tree?.within(id) ?? new Set([id]) };
}

interface PanelData {
  pictures: Picture[];
  favorites: number;
  duplicates: number;
  filter: Filter | undefined;
  tree: () => Promise<FolderTree>;
}

/** Full screen list: all the pictures, the favourites, the duplicates, or one folder. */
export class FilterPanel {
  private readonly element = el('section', 'filter');
  private readonly body = el('div', 'filter-body');
  private readonly search = el('input', 'filter-search');
  private readonly expanded = new Set<number>();
  private counts = new Map<number, number>();
  private selected: number | undefined;
  private opening = 0;

  constructor(private readonly onSelect: (filter: Filter | undefined) => void) {
    this.element.hidden = true;
    this.element.tabIndex = -1;
    this.element.setAttribute('role', 'dialog');
    this.element.setAttribute('aria-label', 'Choisir les images à afficher');
    this.search.type = 'search';
    this.search.placeholder = 'Chercher un dossier';
    this.search.setAttribute('aria-label', 'Chercher un dossier');
    this.search.autocomplete = 'off';

    const bar = el('div', 'filter-bar');
    bar.append(
      button('filter-close', 'Fermer', icon('M6 6l12 12M18 6 6 18'), () => history.back()),
      el('h1', 'filter-title', 'Afficher'),
    );
    this.element.append(bar, this.body);
    document.body.append(this.element);
    window.addEventListener('keydown', (event) => {
      if (!this.element.hidden && event.key === 'Escape') history.back();
    });
  }

  open(data: PanelData): void {
    const { filter } = data;
    this.selected = filter?.kind === 'folder' ? filter.id : undefined;
    this.search.value = '';
    const all = this.createRow('Toutes les images', data.pictures.length, !filter, () => this.onSelect(undefined));
    const favorites = this.createRow('Favoris', data.favorites, filter?.kind === 'favorites', () =>
      this.onSelect({ kind: 'favorites' }),
    );
    const duplicates = this.createRow('Doublons', data.duplicates, filter?.kind === 'duplicates', () =>
      this.onSelect({ kind: 'duplicates' }),
    );
    const folders = el('div');
    this.body.replaceChildren(all, favorites, duplicates, el('h2', 'filter-heading', 'Dossiers'), folders);
    this.element.hidden = false;
    this.body.scrollTop = 0;
    this.element.focus();
    void this.loadFolders(folders, data);
  }

  close(): void {
    this.element.hidden = true;
    this.opening++;
    this.body.replaceChildren();
  }

  private async loadFolders(target: HTMLElement, data: PanelData): Promise<void> {
    const opening = ++this.opening;
    target.replaceChildren(el('p', 'filter-note', 'Chargement des dossiers…'));
    let tree: FolderTree;
    try {
      tree = await data.tree();
    } catch (error) {
      console.warn('folders failed', error);
      if (opening !== this.opening) return;
      const retry = el('button', 'filter-retry', 'Réessayer');
      retry.type = 'button';
      retry.addEventListener('click', () => void this.loadFolders(target, data));
      target.replaceChildren(el('p', 'filter-note', 'Dossiers indisponibles.'), retry);
      return;
    }
    if (opening !== this.opening) return;

    this.counts = tree.counts(data.pictures);
    if (this.selected !== undefined) for (const { id } of tree.ancestors(this.selected)) this.expanded.add(id);
    const results = el('div');
    const update = () => results.replaceChildren(this.createResults(tree, normalize(this.search.value.trim())));
    this.search.oninput = update;
    update();
    target.replaceChildren(this.search, results);
  }

  private createResults(tree: FolderTree, query: string): HTMLElement {
    if (!query) return this.createTree(tree, ROOT);
    const matches = tree.all().filter(({ id, name }) => this.counts.has(id) && normalize(name).includes(query));
    if (matches.length === 0) return el('p', 'filter-note', 'Aucun dossier trouvé.');
    const list = el('ul', 'filter-list');
    for (const folder of matches.slice(0, MAX_RESULTS)) {
      const above = tree.ancestors(folder.id).reverse();
      const item = el('li', 'filter-line');
      item.append(this.createFolder(tree, folder, above.map(({ name }) => name).join(' / ')));
      list.append(item);
    }
    return list;
  }

  /** Folders without any picture are left out. Subfolders are only created once unfolded. */
  private createTree(tree: FolderTree, parent: number): HTMLElement {
    const list = el('ul', 'filter-list');
    const folders = tree.children(parent).filter(({ id }) => this.counts.has(id));
    if (parent === ROOT && this.counts.has(ROOT)) folders.push({ id: ROOT, name: ROOT_NAME, parent: ROOT });

    for (const folder of folders) {
      const item = el('li');
      const line = el('div', 'filter-line');
      line.append(this.createFolder(tree, folder));
      item.append(line);
      if (folder.id !== ROOT && tree.children(folder.id).some(({ id }) => this.counts.has(id))) {
        let content: HTMLElement | undefined;
        const fold = button('filter-fold', `Sous-dossiers de ${folder.name}`, icon('M6 9l6 6 6-6'), () => {
          if (!this.expanded.delete(folder.id)) this.expanded.add(folder.id);
          update();
        });
        const update = () => {
          const open = this.expanded.has(folder.id);
          fold.setAttribute('aria-expanded', String(open));
          if (open && !content) item.append((content = this.createTree(tree, folder.id)));
          if (content) content.hidden = !open;
        };
        line.append(fold);
        update();
      }
      list.append(item);
    }
    return list;
  }

  private createFolder(tree: FolderTree, { id, name }: Folder, path = ''): HTMLButtonElement {
    return this.createRow(
      name,
      this.counts.get(id) ?? 0,
      id === this.selected,
      () => this.onSelect(folderFilter(tree, id, name)),
      path,
    );
  }

  private createRow(name: string, count: number, current: boolean, onClick: () => void, path = ''): HTMLButtonElement {
    const row = el('button', 'filter-row');
    row.type = 'button';
    row.setAttribute('aria-label', `${path ? `${path} / ` : ''}${name}, ${countLabel(count)}`);
    if (current) row.setAttribute('aria-current', 'true');
    const text = el('span', 'filter-name', name);
    if (path) text.append(el('span', 'filter-path', path));
    row.append(text, el('span', 'filter-count', count.toLocaleString('fr-FR')));
    row.addEventListener('click', onClick);
    return row;
  }
}
