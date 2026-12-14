import type { Picture } from './types';

export interface SyncState {
  diffid: number;
  /** Unix milliseconds of the last successful sync. */
  syncedAt: number;
}

export interface Changes {
  reset: boolean;
  put: Picture[];
  remove: number[];
  /** Folders deleted as a whole: their pictures go with them. */
  removedFolders: number[];
}

const DB_NAME = 'galerie';
// Bump to rebuild the index when the way records are computed changes.
const DB_VERSION = 2;

function done(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export class PictureStore {
  private constructor(private readonly db: IDBDatabase) {}

  static async open(): Promise<PictureStore> {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      // Only a cache of pCloud: dropping it just triggers a full sync.
      for (const name of Array.from(request.result.objectStoreNames)) request.result.deleteObjectStore(name);
      request.result.createObjectStore('pictures', { keyPath: 'id' }).createIndex('folder', 'folder');
      request.result.createObjectStore('meta');
    };
    return new PictureStore(await result(request));
  }

  all(): Promise<Picture[]> {
    return result(this.db.transaction('pictures').objectStore('pictures').getAll() as IDBRequest<Picture[]>);
  }

  state(): Promise<SyncState | undefined> {
    return result(this.db.transaction('meta').objectStore('meta').get('sync') as IDBRequest<SyncState | undefined>);
  }

  /** Applies one page of changes and its diffid in a single transaction. */
  async apply(changes: Changes, state: SyncState): Promise<void> {
    const transaction = this.db.transaction(['pictures', 'meta'], 'readwrite');
    const pictures = transaction.objectStore('pictures');
    if (changes.reset) pictures.clear();
    for (const picture of changes.put) pictures.put(picture);
    for (const id of changes.remove) pictures.delete(id);
    for (const folder of changes.removedFolders) {
      const keys = pictures.index('folder').getAllKeys(folder);
      keys.onsuccess = () => keys.result.forEach((key) => pictures.delete(key));
    }
    transaction.objectStore('meta').put(state, 'sync');
    await done(transaction);
  }

  async clear(): Promise<void> {
    const transaction = this.db.transaction(['pictures', 'meta'], 'readwrite');
    transaction.objectStore('pictures').clear();
    transaction.objectStore('meta').clear();
    await done(transaction);
  }
}
