import './style.css';
import { CLIENT_ID } from './config';
import { demoPictures, demoSource } from './demo';
import { el } from './dom';
import { Grid } from './grid';
import { clearSession, consumeRedirect, loadSession, PCloudClient, PCloudError, startLogin, type Session } from './pcloud';
import { PictureStore } from './store';
import { sync } from './sync';
import type { Picture, PictureSource } from './types';
import { Viewer } from './viewer';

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

function showGallery(source: PictureSource): { grid: Grid; setPictures: (pictures: Picture[]) => void } {
  let current: Picture[] = [];
  const viewer = new Viewer(source, (index) => grid.reveal(index));
  const grid: Grid = new Grid(source, (index) => viewer.open(current, index));
  document.body.prepend(grid.element);
  return {
    grid,
    setPictures: (pictures) => {
      current = pictures;
      grid.setPictures(pictures);
    },
  };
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
  const { grid, setPictures } = showGallery(client);

  const redraw = async () => {
    const pictures = await store.all();
    pictures.sort((a, b) => b.date - a.date || b.id - a.id);
    setPictures(pictures);
    return pictures.length;
  };

  // Warm start: the cached index is on screen before any network call.
  let count = await redraw();
  let syncing = false;

  const refresh = async () => {
    if (syncing) return;
    syncing = true;
    let dirty = false;
    let drawnAt = Date.now();
    if (count === 0) grid.setStatus('Indexation…');
    try {
      await sync(client, store, async (changed) => {
        dirty ||= changed;
        // A cached grid is only redrawn once, at the end.
        if (dirty && Date.now() - drawnAt > REDRAW_MS) {
          count = await redraw();
          dirty = false;
          drawnAt = Date.now();
          grid.setStatus(`Indexation… ${count.toLocaleString('fr-FR')} images`);
        }
      });
      if (dirty) count = await redraw();
      grid.setStatus(count === 0 ? 'Aucune image.' : '');
    } catch (error) {
      console.warn('sync failed', error);
      const reason = error instanceof PCloudError ? error.message : 'pCloud injoignable';
      grid.setStatus(count === 0 || error instanceof PCloudError ? `Synchronisation impossible (${reason}).` : '');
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
  showGallery(demoSource).setPictures(demoPictures(Number(query.get('demo')) || 50_000));
} else {
  consumeRedirect();
  const session = loadSession();
  if (session) void runPCloud(session);
  else showLogin();
}
