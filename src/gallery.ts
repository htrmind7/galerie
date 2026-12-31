import { button, el, icon } from './dom';
import { findDuplicates } from './duplicates';
import { Favorites } from './favorites';
import { type Filter, filterName, FilterPanel, FOLDER_ICON, folderFilter, ROOT_NAME } from './filter';
import { FolderTree, ROOT } from './folders';
import { Grid } from './grid';
import type { Picture, PictureSource } from './types';
import { Viewer } from './viewer';

/** What the current history entry stands for: the Android back button undoes one layer at a time. */
interface Layers {
  filter?: boolean;
  panel?: boolean;
  viewer?: boolean;
}

/** The grid, the viewer and the filter that decides which pictures both of them show. */
export class Gallery {
  private readonly favorites = new Favorites();
  private readonly grid: Grid;
  private readonly viewer: Viewer;
  private readonly panel = new FilterPanel((filter) => this.choose(filter));
  private readonly chip = el('button', 'chip');
  private all: Picture[] = [];
  private visible: Picture[] = [];
  private filter: Filter | undefined;
  /** Picture to go back to when the filter is removed. */
  private returnTo: number | undefined;
  private tree: Promise<FolderTree> | undefined;
  private syncStatus = '';

  constructor(private readonly source: PictureSource) {
    this.grid = new Grid(source, (index) => {
      this.push({ viewer: true });
      this.viewer.open(this.visible, index);
    });
    this.viewer = new Viewer(source, {
      favorites: this.favorites,
      preview: (id) => this.grid.thumbnail(id),
      onFolder: (picture, name) => void this.showFolder(picture, name),
      onClose: (picture) => {
        // A picture may have just left the favourites.
        if (this.filter?.kind === 'favorites') this.update();
        this.reveal(picture.id);
      },
    });

    this.chip.type = 'button';
    this.chip.hidden = true;
    this.chip.addEventListener('click', () => history.back());
    this.grid.element.append(
      button('filter-toggle', 'Choisir un dossier, les favoris ou les doublons', icon(FOLDER_ICON), () => this.openPanel()),
      this.chip,
    );
    document.body.prepend(this.grid.element);

    // After a reload nothing is open any more.
    history.replaceState(null, '');
    window.addEventListener('popstate', (event) => {
      const layers = (event.state ?? {}) as Layers;
      if (!layers.viewer) this.viewer.close();
      if (!layers.panel) this.panel.close();
      if (!layers.filter && this.filter) {
        this.filter = undefined;
        this.show(this.returnTo);
      }
    });
  }

  /** Newest first. */
  setPictures(pictures: Picture[]): void {
    this.all = pictures;
    this.update();
  }

  setStatus(text: string): void {
    this.syncStatus = text;
    this.updateStatus();
  }

  /** Reads the folders again, ahead of the moment they are needed. */
  async refreshFolders(): Promise<void> {
    this.tree = undefined;
    try {
      const tree = await this.folders();
      if (this.filter?.kind !== 'folder') return;
      const { id, name } = this.filter;
      this.filter = folderFilter(tree, id, tree.get(id)?.name ?? name);
      this.update();
    } catch (error) {
      console.warn('folders failed', error);
    }
  }

  private folders(): Promise<FolderTree> {
    if (!this.tree) {
      const tree = this.source.folders().then((folders) => new FolderTree(folders));
      tree.catch(() => {
        if (this.tree === tree) this.tree = undefined;
      });
      this.tree = tree;
    }
    return this.tree;
  }

  private push(layers: Layers): void {
    history.pushState({ filter: this.filter !== undefined, ...layers }, '');
  }

  private openPanel(): void {
    this.push({ panel: true });
    this.panel.open({
      pictures: this.all,
      favorites: this.all.filter(({ id }) => this.favorites.has(id)).length,
      duplicates: findDuplicates(this.all).length,
      filter: this.filter,
      tree: () => this.folders(),
    });
  }

  private async showFolder(picture: Picture, name: string): Promise<void> {
    const id = picture.folder;
    // Without the tree, the folder is shown without its subfolders.
    const tree = await this.folders().catch(() => undefined);
    if (this.viewer.current !== picture) return;
    this.choose(folderFilter(tree, id, id === ROOT ? ROOT_NAME : name), picture.id);
  }

  /** Applies a choice made in the panel or in the viewer, whose history entry is on top. */
  private choose(filter: Filter | undefined, picture?: number): void {
    if (!filter) {
      history.go(this.filter ? -2 : -1);
      return;
    }
    // The filter takes the place of the layer it was chosen in, or reuses the entry of the previous filter.
    if (this.filter) {
      history.back();
    } else {
      history.replaceState({ filter: true } satisfies Layers, '');
      this.returnTo = picture ?? this.grid.centerPicture()?.id;
    }
    this.viewer.close();
    this.panel.close();
    this.filter = filter;
    this.show(picture);
  }

  /** Shows another set of pictures, from the top or around one of them. */
  private show(picture?: number): void {
    this.update();
    this.grid.scrollToTop();
    if (picture !== undefined) this.reveal(picture);
  }

  private reveal(id: number): void {
    this.grid.reveal(this.visible.findIndex((picture) => picture.id === id));
  }

  private update(): void {
    const { filter } = this;
    if (!filter) this.visible = this.all;
    else if (filter.kind === 'favorites') this.visible = this.all.filter(({ id }) => this.favorites.has(id));
    else if (filter.kind === 'duplicates') this.visible = findDuplicates(this.all);
    else this.visible = this.all.filter(({ folder }) => filter.ids.has(folder));

    this.grid.setPictures(this.visible, filter?.kind === 'duplicates');
    this.grid.element.classList.toggle('filtered', filter !== undefined);
    this.chip.hidden = !filter;
    if (filter) {
      const name = filterName(filter);
      this.chip.replaceChildren(el('span', 'chip-name', name), icon('M6 6l12 12M18 6 6 18'));
      this.chip.setAttribute('aria-label', `${name} : revenir à toutes les images`);
    }
    this.updateStatus();
  }

  private updateStatus(): void {
    let empty = '';
    if (this.filter && this.visible.length === 0) {
      empty = {
        favorites: 'Aucun favori. Ouvre une image et touche le cœur.',
        duplicates: 'Aucun doublon.',
        folder: 'Aucune image dans ce dossier.',
      }[this.filter.kind];
    }
    this.grid.setStatus(this.syncStatus || empty);
  }
}
