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

/** Where the grid and the viewer get their links from (pCloud, or the demo). */
export interface PictureSource {
  thumbLinks(ids: number[], size: string): Promise<Map<number, Link>>;
  fileLink(id: number, download: boolean): Promise<Link>;
}
