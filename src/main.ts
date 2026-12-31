import './style.css';
import { CLIENT_ID } from './config';
import { demoPictures, demoSource } from './demo';
import { el } from './dom';
import { Gallery } from './gallery';
import { clearSession, consumeRedirect, loadSession, PCloudClient, PCloudError, startLogin, type Session } from './pcloud';
import { PictureStore } from './store';
import { sync } from './sync';

// While the first indexing runs, redraw at most this often.
const REDRAW_MS = 2000;

function showLogin(): void {
  const screen = el('main', 'login');
  const connect = el('button', 'primary', 'Se connecter à pCloud');
  connect.type = 'button';
  connect.disabled = !CLIENT_ID;
  connect.addEventListener('click', startLogin);
  const hint = CLIENT_ID
    ? "Première fois seulement. L'accès reste sur ce téléphone."
    : 'Application pCloud non configurée : CLIENT_ID manquant dans src/config.ts.';
  screen.append(connect, el('p', 'hint', hint));
  document.body.replaceChildren(screen);
}

async function runPCloud(session: Session): Promise<void> {
  const store = await PictureStore.open();
  let rejected = false;
  const client = new PCloudClient(session, () => {
    if (rejected) return;
    rejected = true;
    clearSession();
    // The index belongs to the account that was just rejected.
    void store.clear().then(() => location.reload());
  });
  const gallery = new Gallery(client);

  const redraw = async () => {
    const pictures = await store.all();
    pictures.sort((a, b) => b.date - a.date || b.id - a.id);
    gallery.setPictures(pictures);
    return pictures.length;
  };

  // Warm start: the cached index is on screen before any network call.
  let count = await redraw();
  let syncing = false;
  let foldersRead = false;

  const refresh = async () => {
    if (syncing) return;
    syncing = true;
    let dirty = false;
    let updated = false;
    let drawnAt = Date.now();
    if (count === 0) gallery.setStatus('Indexation…');
    try {
      await sync(client, store, async (changed) => {
        dirty ||= changed;
        updated ||= changed;
        // A cached grid is only redrawn once, at the end.
        if (dirty && Date.now() - drawnAt > REDRAW_MS) {
          count = await redraw();
          dirty = false;
          drawnAt = Date.now();
          gallery.setStatus(`Indexation… ${count.toLocaleString('fr-FR')} images`);
        }
      });
      if (dirty) count = await redraw();
      gallery.setStatus(count === 0 ? 'Aucune image.' : '');
      if (updated || !foldersRead) void gallery.refreshFolders();
      foldersRead = true;
    } catch (error) {
      console.warn('sync failed', error);
      const reason = error instanceof PCloudError ? error.message : 'pCloud injoignable';
      gallery.setStatus(count === 0 || error instanceof PCloudError ? `Synchronisation impossible (${reason}).` : '');
    } finally {
      syncing = false;
    }
  };

  await refresh();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refresh();
  });
}

const query = new URLSearchParams(location.search);
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('./sw.js');
}

if (query.has('demo')) {
  new Gallery(demoSource).setPictures(demoPictures(Number(query.get('demo')) || 50_000));
} else {
  consumeRedirect();
  const session = loadSession();
  if (session) void runPCloud(session);
  else showLogin();
}
