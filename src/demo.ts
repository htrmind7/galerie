import type { Folder, Link, Picture, PictureSource } from './types';

// "?demo" fills the grid with generated gradients, to try the gestures without an account.

const FOLDERS: Folder[] = [
  { id: 1, name: 'Images', parent: 0 },
  { id: 2, name: 'Paysages', parent: 1 },
  { id: 3, name: 'Montagne', parent: 2 },
  { id: 4, name: 'Mer', parent: 2 },
  { id: 5, name: 'Portraits', parent: 1 },
  { id: 6, name: 'Captures d’écran', parent: 0 },
  { id: 7, name: 'Vide', parent: 0 },
];

// Runs of 40 pictures, spread over the root and every folder but the empty one.
function folderOf(id: number): number {
  return Math.floor(id / 40) % 7;
}

function folderPath(id: number): string {
  const folder = FOLDERS.find((f) => f.id === id);
  return folder ? `${folderPath(folder.parent)}/${folder.name}` : '';
}

// Now and then, a picture is a copy of an older one stored in another folder.
function contentOf(id: number): number {
  return id % 97 === 0 ? id + 60 : id;
}

export function demoPictures(count: number): Picture[] {
  const now = Math.floor(Date.now() / 1000);
  // About 150 pictures a day.
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    date: now - i * 576,
    hash: String(contentOf(i + 1)),
    type: 'image/svg+xml',
    folder: folderOf(i + 1),
  }));
}

function link(id: number): Link {
  const hue = (id * 47) % 360;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600">` +
    `<linearGradient id="g" gradientTransform="rotate(${(id * 37) % 90})">` +
    `<stop stop-color="hsl(${hue},42%,20%)"/><stop offset="1" stop-color="hsl(${(hue + 50) % 360},52%,50%)"/>` +
    `</linearGradient><rect width="400" height="600" fill="url(#g)"/></svg>`;
  return { url: `data:image/svg+xml,${encodeURIComponent(svg)}`, expires: Infinity };
}

export const demoSource: PictureSource = {
  location: async (id) => ({ folder: folderPath(folderOf(id)) || '/', name: `image-${id}.svg` }),
  folders: async () => FOLDERS,
  thumbLinks: async (ids) => new Map(ids.map((id) => [id, link(contentOf(id))])),
};
