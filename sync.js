// Sync through a private GitHub Gist. Each device keeps a full copy; a sync
// pulls the gist, merges (union of review logs, newest edit of each word),
// and pushes the merged result back.

import { exportData, mergeRemote } from './store.js';

const FILE = 'repaso-data.json';
const API = 'https://api.github.com';

export const syncCfg = {
  get token() { return localStorage.getItem('repaso_gh_token') || ''; },
  set token(v) { v ? localStorage.setItem('repaso_gh_token', v.trim()) : localStorage.removeItem('repaso_gh_token'); localStorage.removeItem('repaso_gist_id'); },
  get gistId() { return localStorage.getItem('repaso_gist_id') || ''; },
  set gistId(v) { v ? localStorage.setItem('repaso_gist_id', v) : localStorage.removeItem('repaso_gist_id'); },
  get lastSync() { return +(localStorage.getItem('repaso_last_sync') || 0); },
  set lastSync(v) { localStorage.setItem('repaso_last_sync', String(v)); },
};

export const syncState = { busy: false, error: '', listeners: new Set() };
const emit = () => syncState.listeners.forEach((f) => f());

async function gh(path, init = {}) {
  const r = await fetch(API + path, {
    cache: 'no-store',
    ...init,
    headers: {
      Authorization: 'Bearer ' + syncCfg.token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  if (!r.ok) {
    const err = new Error(r.status === 401 ? 'GitHub token was rejected. Check it in Settings.' :
      r.status === 403 ? 'GitHub refused access. The token needs the “gist” permission.' :
      `GitHub error ${r.status}`);
    err.status = r.status;
    throw err;
  }
  return r.status === 204 ? null : r.json();
}

async function findGist() {
  for (let page = 1; page <= 10; page++) {
    const list = await gh(`/gists?per_page=100&page=${page}`);
    const g = list.find((x) => x.files && x.files[FILE]);
    if (g) return g.id;
    if (list.length < 100) break;
  }
  return '';
}

async function readGist(id) {
  const g = await gh('/gists/' + id);
  const f = g.files && g.files[FILE];
  if (!f) return null;
  let text = f.content;
  if (f.truncated) text = await (await fetch(f.raw_url, { cache: 'no-store' })).text();
  return { text, data: JSON.parse(text) };
}

const body = () => { const d = exportData(); delete d.exported; return JSON.stringify(d); };

export async function sync() {
  if (!syncCfg.token || syncState.busy) return { skipped: true };
  if (!navigator.onLine) { syncState.error = 'Offline — will sync later.'; emit(); return { skipped: true }; }
  syncState.busy = true; syncState.error = ''; emit();
  try {
    let id = syncCfg.gistId;
    let remote = null;
    if (id) {
      try { remote = await readGist(id); }
      catch (e) { if (e.status === 404) { id = ''; } else throw e; }
    }
    if (!id) {
      id = await findGist();
      if (id) remote = await readGist(id);
    }
    if (remote) mergeRemote(remote.data);
    const out = body();
    if (!id) {
      const g = await gh('/gists', { method: 'POST', body: JSON.stringify({
        description: 'Repaso – Spanish flashcard progress (synced by the app)', public: false,
        files: { [FILE]: { content: out } } }) });
      id = g.id;
    } else if (!remote || remote.text !== out) {
      await gh('/gists/' + id, { method: 'PATCH', body: JSON.stringify({ files: { [FILE]: { content: out } } }) });
    }
    syncCfg.gistId = id;
    syncCfg.lastSync = Date.now();
    return { ok: true };
  } catch (e) {
    syncState.error = e.message || String(e);
    return { error: syncState.error };
  } finally {
    syncState.busy = false; emit();
  }
}
