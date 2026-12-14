import type { Link, Picture, PictureSource } from './types';

// "?demo" fills the grid with generated gradients, to try the gestures without an account.

export function demoPictures(count: number): Picture[] {
  const now = Math.floor(Date.now() / 1000);
  // About 150 pictures a day.
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    date: now - i * 576,
    hash: '0',
    type: 'image/svg+xml',
    folder: 0,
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
  location: async (id) => ({ folder: '/Démo', name: `image-${id}.svg` }),
  thumbLinks: async (ids) => new Map(ids.map((id) => [id, link(id)])),
};
