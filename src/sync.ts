import { pictureDate } from './config';
import type { PCloudClient } from './pcloud';
import type { Changes, PictureStore } from './store';

interface Metadata {
  fileid?: number;
  deletedfileid?: number;
  folderid?: number;
  parentfolderid: number;
  created: number;
  modified: number;
  hash?: number | string;
  contenttype?: string;
  thumb?: boolean;
}

interface DiffEntry {
  event: string;
  diffid: number;
  time: number;
  metadata?: Metadata;
}

const PAGE_SIZE = 5000;
// pCloud may compact events older than 6 months: rebuild from scratch before that.
const MAX_AGE_MS = 150 * 24 * 3600 * 1000;

function toChanges(entries: DiffEntry[]): Changes {
  // Events are replayed in order, so the last one about a file wins.
  const files = new Map<number, Changes['put'][number] | null>();
  const folders: number[] = [];
  let reset = false;

  for (const { event, time, metadata } of entries) {
    if (event === 'reset') {
      reset = true;
      files.clear();
      folders.length = 0;
    } else if (!metadata) {
      continue;
    } else if (event === 'createfile' || event === 'modifyfile') {
      if (metadata.deletedfileid) files.set(metadata.deletedfileid, null);
      const id = metadata.fileid!;
      const type = metadata.contenttype ?? '';
      const isPicture = type.startsWith('image/') && metadata.thumb === true;
      files.set(
        id,
        isPicture
          ? { id, type, date: pictureDate(metadata, time), hash: String(metadata.hash), folder: metadata.parentfolderid }
          : null,
      );
    } else if (event === 'deletefile') {
      files.set(metadata.fileid!, null);
    } else if (event === 'deletefolder') {
      folders.push(metadata.folderid!);
    }
  }

  const changes: Changes = { reset, put: [], remove: [], removedFolders: folders };
  for (const [id, picture] of files) {
    if (picture) changes.put.push(picture);
    else changes.remove.push(id);
  }
  return changes;
}

/**
 * Brings the local index up to date with the "diff" feed of the whole account.
 * The first run replays everything; later runs only fetch what changed.
 */
export async function sync(
  client: PCloudClient,
  store: PictureStore,
  onPage: (changed: boolean) => Promise<void>,
): Promise<void> {
  const state = await store.state();
  const stale = state !== undefined && Date.now() - state.syncedAt > MAX_AGE_MS;
  if (stale) await store.clear();
  let diffid = state && !stale ? state.diffid : 0;

  for (;;) {
    const reply = await client.call<{ entries: DiffEntry[]; diffid: number }>('diff', {
      diffid,
      limit: PAGE_SIZE,
    });
    if (reply.entries.length === 0) {
      await store.apply(
        { reset: false, put: [], remove: [], removedFolders: [] },
        { diffid: reply.diffid ?? diffid, syncedAt: Date.now() },
      );
      return;
    }
    const changes = toChanges(reply.entries);
    // Saved with its page, so an interrupted first sync resumes where it stopped.
    diffid = reply.diffid;
    await store.apply(changes, { diffid, syncedAt: Date.now() });
    await onPage(
      changes.reset || changes.put.length > 0 || changes.remove.length > 0 || changes.removedFolders.length > 0,
    );
  }
}
