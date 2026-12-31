import type { Picture } from './types';

/**
 * Pictures whose content exists more than once, whatever their names and folders.
 * The copies of a picture follow each other; the most recent sets come first.
 */
export function findDuplicates(pictures: Picture[]): Picture[] {
  const sets = new Map<string, Picture[]>();
  for (const picture of pictures) {
    // Written by the index when pCloud gives no hash.
    if (picture.hash === 'undefined') continue;
    const copies = sets.get(picture.hash);
    if (copies) copies.push(picture);
    else sets.set(picture.hash, [picture]);
  }
  return [...sets.values()].filter((copies) => copies.length > 1).flat();
}
