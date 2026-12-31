export interface Picture {
  id: number;
  /** Grouping date, unix seconds. */
  date: number;
  hash: string;
  type: string;
  folder: number;
}

export interface Link {
  url: string;
  /** Unix milliseconds. */
  expires: number;
}

/** Where a file sits in the account, to find it again in pCloud. */
export interface Location {
  /** Folder path from the root, such as "/Images/2026". */
  folder: string;
  name: string;
}

export interface Folder {
  id: number;
  name: string;
  /** 0 is the root of the account. */
  parent: number;
}

/** Where the grid and the viewer get their links from (pCloud, or the demo). */
export interface PictureSource {
  thumbLinks(ids: number[], size: string): Promise<Map<number, Link>>;
  location(id: number): Promise<Location>;
  /** Every folder of the account, the root left out. */
  folders(): Promise<Folder[]>;
}
