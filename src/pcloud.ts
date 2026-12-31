import { CLIENT_ID } from './config';
import type { Folder, Link, Location, PictureSource } from './types';

export interface Session {
  token: string;
  host: string;
}

const SESSION_KEY = 'galerie.session';
const STATE_KEY = 'galerie.oauthState';
const API_HOSTS = ['api.pcloud.com', 'eapi.pcloud.com'];
// 1000: log in required, 2000: log in failed, 2094/2095: invalid or revoked access token.
const AUTH_ERRORS = new Set([1000, 2000, 2094, 2095]);

export class PCloudError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(`pCloud ${code}: ${message}`);
  }

  get isAuth(): boolean {
    return AUTH_ERRORS.has(this.code);
  }
}

function redirectUri(): string {
  return location.origin + location.pathname;
}

export function startLogin(): void {
  const state = crypto.randomUUID();
  localStorage.setItem(STATE_KEY, state);
  const query = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: 'token',
    redirect_uri: redirectUri(),
    state,
  });
  location.assign(`https://my.pcloud.com/oauth2/authorize?${query}`);
}

/** Stores the session returned in the URL fragment, then cleans the URL. */
export function consumeRedirect(): void {
  const params = new URLSearchParams(location.hash.slice(1));
  const token = params.get('access_token');
  if (!token) return;
  history.replaceState(null, '', redirectUri());

  const host = params.get('hostname') ?? (params.get('locationid') === '2' ? API_HOSTS[1] : API_HOSTS[0]);
  const expected = localStorage.getItem(STATE_KEY);
  localStorage.removeItem(STATE_KEY);
  // A crafted link must not be able to plant a token or point the app elsewhere.
  if (!expected || params.get('state') !== expected || !API_HOSTS.includes(host)) return;
  localStorage.setItem(SESSION_KEY, JSON.stringify({ token, host } satisfies Session));
}

export function loadSession(): Session | null {
  const raw = localStorage.getItem(SESSION_KEY);
  return raw ? (JSON.parse(raw) as Session) : null;
}

export function clearSession(): void {
  localStorage.removeItem(SESSION_KEY);
}

interface LinkReply {
  result: number;
  hosts: string[];
  path: string;
  expires: string | number;
}

function toLink(reply: LinkReply): Link {
  const expires = typeof reply.expires === 'number' ? reply.expires * 1000 : Date.parse(reply.expires);
  return { url: `https://${reply.hosts[0]}${reply.path}`, expires };
}

interface Entry {
  name: string;
  parentfolderid: number;
}

interface FolderEntry extends Entry {
  folderid: number;
  contents?: FolderEntry[];
}

export class PCloudClient implements PictureSource {
  private readonly parents = new Map<number, Promise<Entry>>();

  constructor(
    private readonly session: Session,
    private readonly onAuthError: () => void,
  ) {}

  async call<T>(method: string, params: Record<string, string | number>): Promise<T> {
    const body = new URLSearchParams({ access_token: this.session.token, timeformat: 'timestamp' });
    for (const [key, value] of Object.entries(params)) body.set(key, String(value));
    // A form POST is a "simple" CORS request and keeps the token out of URLs.
    const response = await fetch(`https://${this.session.host}/${method}`, { method: 'POST', body });
    if (!response.ok) throw new Error(`pCloud HTTP ${response.status}`);
    const reply = (await response.json()) as { result: number; error?: string };
    if (reply.result !== 0) {
      const error = new PCloudError(reply.result, reply.error ?? 'unknown error');
      if (error.isAuth) this.onAuthError();
      throw error;
    }
    return reply as T;
  }

  async thumbLinks(ids: number[], size: string): Promise<Map<number, Link>> {
    const reply = await this.call<{ thumbs: (LinkReply & { fileid: number })[] }>('getthumbslinks', {
      fileids: ids.join(','),
      size,
    });
    return new Map(reply.thumbs.filter((t) => t.result === 0).map((t) => [t.fileid, toLink(t)]));
  }

  async location(id: number): Promise<Location> {
    const { metadata } = await this.call<{ metadata: Entry }>('stat', { fileid: id });
    const names: string[] = [];
    // 0 is the root of the account.
    for (let folderId = metadata.parentfolderid; folderId !== 0; ) {
      const folder = await this.folder(folderId);
      names.unshift(folder.name);
      folderId = folder.parentfolderid;
    }
    return { folder: `/${names.join('/')}`, name: metadata.name };
  }

  async folders(): Promise<Folder[]> {
    const { metadata } = await this.call<{ metadata: FolderEntry }>('listfolder', {
      folderid: 0,
      recursive: 1,
      nofiles: 1,
    });
    const folders: Folder[] = [];
    const queue = [...(metadata.contents ?? [])];
    for (let entry = queue.pop(); entry; entry = queue.pop()) {
      folders.push({ id: entry.folderid, name: entry.name, parent: entry.parentfolderid });
      for (const child of entry.contents ?? []) queue.push(child);
    }
    return folders;
  }

  /** Cached for the session: neighbouring pictures share their folders. */
  private folder(folderid: number): Promise<Entry> {
    let entry = this.parents.get(folderid);
    if (!entry) {
      entry = this.call<{ metadata: Entry }>('listfolder', { folderid, nofiles: 1 }).then((reply) => reply.metadata);
      entry.catch(() => this.parents.delete(folderid));
      this.parents.set(folderid, entry);
    }
    return entry;
  }
}
