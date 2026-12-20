// Local storage (IndexedDB), the review log, and everything derived from it.
//
// The source of truth is an append-only review log plus a small map of notes
// (words you added or edited). Card states are rebuilt by replaying the log
// through FSRS, which makes syncing between devices a simple union.

import { newCard, review, preview, retrievability, CONST } from './fsrs.js';

const DB_NAME = 'repaso';
const KEY = 'state';
const { DAY } = CONST;
const DAY_START_HOUR = 4; // a "study day" runs 4am to 4am

export const DEFAULT_SETTINGS = {
  newPerDay: 8,
  maxReviews: 150,
  retention: 0.9,
  voiceURI: '',
  rate: 0.9,
  autoplay: true,
  answerMode: 'type', // 'type' | 'speak'
  cloze: true,
  upd: 0,
};

function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbGet(k) {
  const db = await idb();
  return new Promise((res, rej) => {
    const q = db.transaction('kv').objectStore('kv').get(k);
    q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
  });
}
async function idbSet(k, v) {
  const db = await idb();
  return new Promise((res, rej) => {
    const t = db.transaction('kv', 'readwrite');
    t.objectStore('kv').put(v, k);
    t.oncomplete = () => res(); t.onerror = () => rej(t.error);
  });
}

export const store = {
  state: null,   // persisted: { v, deviceId, logs, notes, settings }
  starter: [],   // starter deck entries
  notes: new Map(), // merged note view: id -> note
  cards: new Map(), // cardId -> FSRS card state (+ firstTs)
  listeners: new Set(),
};

export function uid() {
  return Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
}

export async function load() {
  let s = await idbGet(KEY);
  if (!s) {
    s = { v: 1, deviceId: uid(), logs: [], notes: {}, settings: { ...DEFAULT_SETTINGS } };
  }
  s.settings = { ...DEFAULT_SETTINGS, ...s.settings };
  store.state = s;
  try {
    const r = await fetch('starter.json');
    store.starter = await r.json();
  } catch (e) { console.warn('starter deck not loaded', e); store.starter = []; }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  rebuild();
}

let saveTimer = null;
export function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => idbSet(KEY, store.state), 50);
  store.listeners.forEach((f) => f());
}
export function saveNow() { clearTimeout(saveTimer); return idbSet(KEY, store.state); }
export function onChange(f) { store.listeners.add(f); }

// ---------- notes ----------

export function rebuildNotes() {
  const m = new Map();
  for (const e of store.starter) {
    m.set('s' + e.r, { id: 's' + e.r, rank: e.r, src: 'starter', es: e.es, en: e.en, pos: e.pos,
      alt: e.alt || [], ex: e.ex || '', exEn: e.exEn || '', cloze: e.cloze || '', note: e.note || '',
      conj: e.conj || null, conjNote: e.conjNote || '' });
  }
  let i = 0;
  for (const [id, n] of Object.entries(store.state.notes)) {
    const base = m.get(id);
    const merged = { ...(base || { id, src: 'user', rank: 100000 + (n.created || 0) / 1e9 }), ...n, id };
    m.set(id, merged);
    i++;
  }
  store.notes = m;
}

export function saveNote(n) {
  const now = Date.now();
  const id = n.id || 'u' + uid();
  const prev = store.state.notes[id] || {};
  store.state.notes[id] = { ...prev, ...n, id, created: prev.created || n.created || now, upd: now };
  if (!store.state.notes[id].src) store.state.notes[id].src = id.startsWith('s') ? 'starter' : 'user';
  rebuildNotes();
  save();
  return id;
}

export function deleteNote(id) { saveNote({ id, deleted: true }); }
export function setSuspended(id, v) { saveNote({ id, suspended: !!v }); }

export function activeNotes() {
  return [...store.notes.values()].filter((n) => !n.deleted);
}

// ---------- review log & card states ----------
// log entry: [ts, cardId, grade, durationMs, deviceId]

const opts = () => ({ retention: store.state.settings.retention });

export function rebuildCards() {
  const logs = store.state.logs;
  logs.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1));
  const cards = new Map();
  for (const [ts, id, g] of logs) {
    const c = cards.get(id) || { ...newCard(), firstTs: ts };
    const n = review(c, g, ts, { ...opts(), seed: id });
    n.firstTs = c.firstTs;
    cards.set(id, n);
  }
  store.cards = cards;
}

export function rebuild() { rebuildNotes(); rebuildCards(); }

export function cardState(id) { return store.cards.get(id) || { ...newCard(), firstTs: 0 }; }

export function previewCard(id, now = Date.now()) {
  return preview(cardState(id), now, { ...opts(), seed: id });
}

export function recordReview(id, g, durMs) {
  const ts = Date.now();
  const entry = [ts, id, g, Math.min(60000, Math.round(durMs || 0)), store.state.deviceId];
  store.state.logs.push(entry);
  const c = cardState(id);
  const n = review(c, g, ts, { ...opts(), seed: id });
  n.firstTs = c.firstTs || ts;
  store.cards.set(id, n);
  save();
  return n;
}

export function undoLast() {
  const logs = store.state.logs;
  const dev = store.state.deviceId;
  for (let i = logs.length - 1; i >= 0; i--) {
    if (logs[i][4] === dev) { const [e] = logs.splice(i, 1); rebuildCards(); save(); return e; }
  }
  return null;
}

// ---------- days ----------

export function dayKey(ts) {
  const d = new Date(ts - DAY_START_HOUR * 3600 * 1000);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
export function endOfDay(ts = Date.now()) {
  const d = new Date(ts - DAY_START_HOUR * 3600 * 1000);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 1);
  return d.getTime() + DAY_START_HOUR * 3600 * 1000;
}
export function startOfDay(ts = Date.now()) { return endOfDay(ts) - DAY; }

// ---------- queue ----------

const cardIds = (n) => [n.id + ':r', n.id + ':p'];

export function todayCounts(now = Date.now()) {
  const sod = startOfDay(now);
  let newR = 0, newP = 0, reviewsDone = 0, timeMs = 0;
  const seen = new Set();
  for (let i = store.state.logs.length - 1; i >= 0; i--) {
    const [ts, id, , dur] = store.state.logs[i];
    if (ts < sod) break;
    timeMs += dur || 0;
    const c = store.cards.get(id);
    if (c && c.firstTs >= sod) { if (!seen.has(id)) { seen.add(id); id.endsWith(':r') ? newR++ : newP++; } }
    else reviewsDone++;
  }
  return { newR, newP, reviewsDone, timeMs };
}

// Builds today's queue. Returns { learning:[], reviews:[], fresh:[] } of card ids.
export function buildQueue(now = Date.now()) {
  const s = store.state.settings;
  const eod = endOfDay(now);
  const counts = todayCounts(now);
  const learning = [], reviews = [];
  const notes = activeNotes().filter((n) => !n.suspended);
  const byId = new Map(notes.map((n) => [n.id, n]));

  for (const [id, c] of store.cards) {
    const nid = id.slice(0, id.lastIndexOf(':'));
    if (!byId.has(nid)) continue;
    if (c.phase === 'learning' || c.phase === 'relearning') learning.push(id);
    else if (c.phase === 'review' && c.due < eod) reviews.push(id);
  }
  // Most-at-risk first: lowest current recall probability.
  reviews.sort((a, b) => {
    const ca = store.cards.get(a), cb = store.cards.get(b);
    return retrievability((now - ca.last) / DAY, ca.S) - retrievability((now - cb.last) / DAY, cb.S);
  });
  const reviewsLeft = Math.max(0, s.maxReviews - counts.reviewsDone);
  const dueReviews = reviews.slice(0, reviewsLeft);
  learning.sort((a, b) => store.cards.get(a).due - store.cards.get(b).due);

  // New cards. If the review pile is large, hold back new words (keeps the
  // daily load stable instead of snowballing).
  const backlogFactor = reviews.length > s.maxReviews ? 0 : reviews.length > s.maxReviews * 0.6 ? 0.5 : 1;
  const fresh = [];
  let wantP = Math.max(0, Math.round(s.newPerDay * backlogFactor) - counts.newP);
  let wantR = Math.max(0, Math.round(s.newPerDay * backlogFactor) - counts.newR);
  const sod = startOfDay(now);

  // Words you added or asked to learn next come first, oldest request first;
  // then the starter deck in order.
  const ordered = notes.slice().sort((a, b) =>
    (a.prio ? 0 : 1) - (b.prio ? 0 : 1) || (a.prio || 0) - (b.prio || 0) || a.rank - b.rank);
  // Production cards unlock once you've met the word on an earlier day.
  if (wantP > 0) {
    for (const n of ordered) {
      if (wantP <= 0) break;
      const r = store.cards.get(n.id + ':r');
      if (r && r.firstTs < sod && !store.cards.has(n.id + ':p')) { fresh.push(n.id + ':p'); wantP--; }
    }
  }
  if (wantR > 0) {
    for (const n of ordered) {
      if (wantR <= 0) break;
      if (!store.cards.has(n.id + ':r')) { fresh.push(n.id + ':r'); wantR--; }
    }
  }
  return { learning, reviews: dueReviews, fresh, reviewsTotal: reviews.length };
}

export function noteOf(cardId) {
  return store.notes.get(cardId.slice(0, cardId.lastIndexOf(':')));
}

// ---------- stats ----------

export function stats(now = Date.now()) {
  const logs = store.state.logs;
  const days = new Map(); // dayKey -> {n, ms}
  for (const [ts, , , dur] of logs) {
    const k = dayKey(ts);
    const d = days.get(k) || { n: 0, ms: 0 };
    d.n++; d.ms += dur || 0; days.set(k, d);
  }
  // Streak with freezes: earn one freeze per 7 study days in a row (max 2);
  // a single missed day uses a freeze instead of breaking the streak.
  const studied = new Set(days.keys());
  let streak = 0, freezes = 0, run = 0, best = 0;
  if (studied.size) {
    const firstKey = [...studied].sort()[0];
    let t = startOfDay(new Date(firstKey + 'T12:00:00').getTime() + DAY_START_HOUR * 3600e3) + DAY / 2;
    const todayKey = dayKey(now);
    while (dayKey(t) <= todayKey) {
      const k = dayKey(t);
      if (studied.has(k)) {
        streak++; run++;
        if (run % 7 === 0 && freezes < 2) freezes++;
      } else if (k !== todayKey) {
        if (freezes > 0) { freezes--; run = 0; } else { streak = 0; run = 0; }
      }
      best = Math.max(best, streak);
      t += DAY;
    }
  }

  let words = 0, known = 0, mature = 0;
  for (const n of activeNotes()) {
    const r = store.cards.get(n.id + ':r');
    if (!r) continue;
    words++;
    if (r.phase === 'review' && r.S >= 7) known++;
    const p = store.cards.get(n.id + ':p');
    if (r.S >= 21 && p && p.S >= 21) mature++;
  }

  // True retention: reviews of graduated cards that weren't "Again", last 30 days.
  const since = now - 30 * DAY;
  let pass = 0, tot = 0;
  const replay = new Map();
  for (const [ts, id, g] of logs) {
    const c = replay.get(id) || newCard();
    if (ts >= since && c.phase === 'review') { tot++; if (g > 1) pass++; }
    replay.set(id, review(c, g, ts, { ...opts(), seed: id }));
  }

  // Forecast of due reviews, next 14 days.
  const forecast = new Array(14).fill(0);
  const eod = endOfDay(now);
  for (const c of store.cards.values()) {
    if (c.phase !== 'review') continue;
    const i = c.due < eod ? 0 : Math.floor((c.due - eod) / DAY) + 1;
    if (i < 14) forecast[i]++;
  }

  const last30 = [];
  for (let i = 29; i >= 0; i--) {
    const k = dayKey(now - i * DAY);
    const d = days.get(k) || { n: 0, ms: 0 };
    last30.push({ k, n: d.n, min: d.ms / 60000 });
  }
  const studyDays = last30.filter((d) => d.n > 0);
  const avgMin = studyDays.length ? studyDays.reduce((a, d) => a + d.min, 0) / studyDays.length : 0;

  return { streak, best, freezes, studiedToday: studied.has(dayKey(now)), words, known, mature,
    retention: tot ? pass / tot : null, retentionN: tot, forecast, last30, avgMin,
    totalReviews: logs.length, starterSeen: [...store.cards.keys()].filter((k) => k.startsWith('s') && k.endsWith(':r')).length };
}

// ---------- import / export / merge ----------

export function mergeRemote(remote) {
  if (!remote || !remote.logs) return false;
  const s = store.state;
  let changed = false;
  const key = (e) => e[0] + '|' + e[1] + '|' + (e[4] || '');
  const have = new Set(s.logs.map(key));
  for (const e of remote.logs) if (!have.has(key(e))) { s.logs.push(e); have.add(key(e)); changed = true; }
  for (const [id, n] of Object.entries(remote.notes || {})) {
    const mine = s.notes[id];
    if (!mine || (n.upd || 0) > (mine.upd || 0)) { s.notes[id] = n; changed = true; }
  }
  if (remote.settings && (remote.settings.upd || 0) > (s.settings.upd || 0)) {
    s.settings = { ...DEFAULT_SETTINGS, ...remote.settings }; changed = true;
  }
  if (changed) { rebuild(); save(); }
  return changed;
}

export function exportData() {
  const { logs, notes, settings } = store.state;
  return { app: 'repaso', v: 1, exported: Date.now(), logs, notes, settings };
}

export function updateSettings(patch) {
  store.state.settings = { ...store.state.settings, ...patch, upd: Date.now() };
  if ('retention' in patch) rebuildCards();
  save();
}

export async function resetAll() {
  store.state = { v: 1, deviceId: uid(), logs: [], notes: {}, settings: { ...DEFAULT_SETTINGS } };
  await saveNow();
  rebuild();
}
