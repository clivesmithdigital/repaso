import * as S from './store.js';
import { store } from './store.js';
import { sync, syncCfg, syncState } from './sync.js';
import { fillWord, aiCfg, testKey } from './ai.js';
import * as V from './speech.js';
import { checkAnswer, strip } from './check.js';
import { formatDuration, formatWhen, CONST } from './fsrs.js';
import { conjugate, irregularMask, PERSONS, GUSTAR_NOTE } from './conjugate.js';

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const main = $('#main');
const POS = { n: 'noun', v: 'verb', adj: 'adjective', adv: 'adverb', pron: 'pronoun', prep: 'preposition',
  conj: 'conjunction', det: 'determiner', num: 'number', interj: 'interjection', phrase: 'phrase' };
const set = () => store.state.settings;
const say = (t) => V.speak(t, { voiceURI: set().voiceURI, rate: set().rate });
const isDesktop = matchMedia('(hover: hover) and (pointer: fine)').matches;

function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), ms);
}

function extraNewKey() { return 'repaso_extra_' + S.dayKey(Date.now()); }
function extraNew() { return +(localStorage.getItem(extraNewKey()) || 0); }

function queue() {
  const s = set();
  const saved = s.newPerDay;
  s.newPerDay = saved + extraNew();
  try { return S.buildQueue(); } finally { s.newPerDay = saved; }
}

// ---------------- router ----------------

const views = { home, study, add, words, stats, settings, help };
let cleanup = null;

function render() {
  const [route, arg] = (location.hash.slice(1) || 'home').split('/');
  if (cleanup) { cleanup(); cleanup = null; }
  const view = views[route] || home;
  document.body.dataset.route = route in views ? route : 'home';
  $$('#tabs a').forEach((a) => a.classList.toggle('on', a.getAttribute('href') === '#' + document.body.dataset.route));
  main.scrollTop = 0; window.scrollTo(0, 0);
  view(arg ? decodeURIComponent(arg) : undefined);
}
window.addEventListener('hashchange', render);

// ---------------- home ----------------

function syncBadge() {
  if (!syncCfg.token) return `<a class="sync off" href="#settings">Sync off</a>`;
  if (syncState.busy) return `<span class="sync busy">Syncing…</span>`;
  if (syncState.error) return `<button class="sync err" data-act="sync" title="${esc(syncState.error)}">Sync issue ↻</button>`;
  const ago = syncCfg.lastSync ? formatDuration(Math.max(60000, Date.now() - syncCfg.lastSync)) + ' ago' : 'never';
  return `<button class="sync ok" data-act="sync">Synced ${ago}</button>`;
}

function home() {
  const q = queue();
  const st = S.stats();
  const now = Date.now();
  const learnDue = q.learning.filter((id) => store.cards.get(id).due <= now + 20 * 60000).length;
  const total = q.reviews.length + q.fresh.length + learnDue;
  const estMin = Math.max(1, Math.round((q.reviews.length * 9 + q.fresh.length * 25 + learnDue * 10) / 60));
  const counts = S.todayCounts();
  const doneToday = counts.reviewsDone + counts.newR + counts.newP;
  main.innerHTML = `
    <header class="top"><h1>Repaso</h1><div id="syncBadge">${syncBadge()}</div></header>
    <section class="card streak ${st.studiedToday ? 'done' : ''}">
      <div class="flame">${st.streak > 0 ? '🔥' : '🌱'}</div>
      <div>
        <div class="big">${st.streak} day${st.streak === 1 ? '' : 's'}</div>
        <div class="muted">${st.studiedToday ? 'Streak safe for today ✓' : st.streak ? 'Study today to keep your streak' : 'Start your streak today'}</div>
      </div>
      <div class="freezes" title="Streak freezes: earned every 7 days in a row, protect one missed day">${'❄️'.repeat(st.freezes) || ''}</div>
    </section>
    <section class="card today">
      ${total ? `
        <div class="row3">
          <div><b>${q.reviews.length + learnDue}</b><span>reviews</span></div>
          <div><b>${q.fresh.length}</b><span>new</span></div>
          <div><b>~${estMin}</b><span>minutes</span></div>
        </div>
        <button class="primary big-btn" data-act="start">${doneToday ? 'Continue' : 'Start today’s session'}</button>
      ` : `
        <div class="alldone"><div class="emoji">🎉</div><b>¡Listo! You're done for today.</b>
        <p class="muted">${doneToday ? `${doneToday} words practised today. ` : ''}Come back tomorrow — the spacing is what makes it stick.</p></div>
        <button class="secondary" data-act="more">Learn 5 extra new words</button>
      `}
    </section>
    <a class="card addcta" href="#add"><span class="plus">＋</span><div><b>Add a word you heard</b><div class="muted">From a video, a show, a conversation…</div></div></a>
    <section class="card mini-stats">
      <div><b>${st.words}</b><span>words met</span></div>
      <div><b>${st.known}</b><span>known</span></div>
      <div><b>${st.retention == null ? '–' : Math.round(st.retention * 100) + '%'}</b><span>recall (30d)</span></div>
    </section>
    <p class="muted center small">Starter deck: ${st.starterSeen} / ${store.starter.length} words met</p>
  `;
  main.onclick = (e) => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'start') { V.unlock(); location.hash = 'study'; }
    if (a.dataset.act === 'more') { V.unlock(); localStorage.setItem(extraNewKey(), String(extraNew() + 5)); location.hash = 'study'; }
    if (a.dataset.act === 'sync') doSync(true);
  };
  const off = () => { const b = $('#syncBadge'); if (b) b.innerHTML = syncBadge(); };
  syncState.listeners.add(off);
  cleanup = () => { syncState.listeners.delete(off); main.onclick = null; };
}

async function doSync(manual) {
  const r = await sync();
  if (r.error && manual) toast(r.error, 4000);
  else if (r.ok && manual) toast('Synced ✓');
  if (r.ok && document.body.dataset.route === 'home') render();
}

// ---------------- study ----------------

function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); }

function pickNext(sess) {
  const now = Date.now();
  const q = queue();
  const lastNote = sess.lastId ? sess.lastId.split(":")[0] : null;
  const notLast = (id) => id !== sess.lastId && id.split(":")[0] !== lastNote;
  const dueLearning = q.learning.filter((id) => store.cards.get(id).due <= now && notLast(id));
  if (dueLearning.length) return dueLearning[0];
  // Mix new words in among reviews (one new card every ~4 reviews).
  const reviews = q.reviews.filter(notLast);
  const fresh = q.fresh.filter(notLast);
  if (fresh.length && (!reviews.length || sess.sinceNew >= 4)) return fresh[0];
  if (reviews.length) return reviews[0];
  if (fresh.length) return fresh[0];
  // Only learning cards left: show the soonest if within 20 minutes.
  const soon = q.learning.filter((id) => store.cards.get(id).due <= now + 20 * 60000);
  const other = soon.filter(notLast);
  if (other.length) return other[0];
  // Only the other direction of the last word is left: show it anyway.
  const rest = [...q.learning.filter((id) => store.cards.get(id).due <= now), ...q.reviews, ...q.fresh, ...soon]
    .filter((id) => id !== sess.lastId);
  if (rest.length) return rest[0];
  if (soon.length) return soon[0];
  return null;
}

function study() {
  document.body.dataset.route = 'study';
  const sess = { start: Date.now(), n: 0, again: 0, newN: 0, sinceNew: 0, lastId: null, ms: 0 };
  let card = null, shownAt = 0, phase = 'front', result = null, stopListen = null;

  function next() {
    const id = pickNext(sess);
    if (!id) return finish();
    const note = S.noteOf(id);
    const c = S.cardState(id);
    const dir = id.endsWith(':r') ? 'r' : 'p';
    let mode = dir === 'r' ? 'recog' : 'produce';
    if (dir === 'p' && set().cloze && c.phase === 'review' && c.S >= 7 && note.ex && note.cloze &&
        note.ex.includes(note.cloze) && hash(id + S.dayKey(Date.now())) % 3 === 0) mode = 'cloze';
    card = { id, note, c, dir, mode, isNew: c.phase === 'new' };
    phase = 'front'; result = null; shownAt = Date.now();
    draw();
    if (mode === 'recog' && set().autoplay) say(note.es);
  }

  function header() {
    const q = queue();
    const left = q.reviews.length + q.fresh.length + q.learning.filter((i) => store.cards.get(i).due <= Date.now() + 20 * 60000).length;
    return `<header class="study-top">
      <a href="#home" class="icon-btn" aria-label="Close">✕</a>
      <div class="progress"><div style="width:${Math.min(100, (sess.n / Math.max(1, sess.n + left)) * 100)}%"></div></div>
      <span class="muted small">${left} left</span>
      <button class="icon-btn" data-act="undo" ${sess.n ? '' : 'disabled'} aria-label="Undo">↶</button>
    </header>`;
  }

  function exampleHtml(n, blank) {
    if (!n.ex) return '';
    let ex = esc(n.ex);
    if (n.cloze && n.ex.includes(n.cloze)) {
      ex = ex.replace(esc(n.cloze), blank ? '<span class="blank">_____</span>' : `<b>${esc(n.cloze)}</b>`);
    }
    return ex;
  }

  function gradeButtons(suggest) {
    const pv = S.previewCard(card.id);
    const now = Date.now();
    const lbl = ['Forgot', 'Barely', 'Got it', 'Easy'];
    return `<div class="grades">${pv.map((o, i) => `
      <button class="g g${i + 1} ${suggest === i + 1 ? 'sug' : ''}" data-g="${i + 1}">
        <span>${lbl[i]}</span><small>${formatWhen(o.due - now)}</small></button>`).join('')}</div>`;
  }

  function backInfo(n, showEs) {
    return `
      ${showEs ? `<div class="answer-es"><span>${esc(n.es)}</span> <button class="icon-btn spk" data-say="${esc(n.es)}" aria-label="Play">🔊</button></div>` : ''}
      ${n.ex ? `<div class="ex"><div>${exampleHtml(n)} <button class="icon-btn spk sm" data-say="${esc(n.ex)}" aria-label="Play sentence">🔊</button></div><div class="muted">${esc(n.exEn)}</div></div>` : ''}
      ${n.note ? `<div class="note">💡 ${esc(n.note)}</div>` : ''}
      ${conjFor(n) ? `<button class="secondary conj-btn" data-act="conj">Show conjugation · present tense</button>` : ''}
      <button class="link small" data-act="edit">Edit card</button>`;
  }

  function draw() {
    const n = card.note;
    let body = '';
    const tag = `<div class="tags">${card.isNew ? '<span class="tag new">new word</span>' : ''}<span class="tag">${card.dir === 'r' ? 'Spanish → English' : card.mode === 'cloze' ? 'Fill the gap' : 'English → Spanish'}</span>${n.pos ? `<span class="tag pos">${POS[n.pos] || n.pos}</span>` : ''}</div>`;

    if (card.mode === 'recog') {
      body = `${tag}
        <div class="prompt es">${esc(n.es)} <button class="icon-btn spk" data-say="${esc(n.es)}" aria-label="Play">🔊</button></div>
        ${phase === 'front' ? `
          <p class="muted center">What does it mean? Say it in your head, then check.</p>
          <div class="actions"><button class="primary big-btn" data-act="reveal">Show answer</button></div>` : `
          <div class="answer-en">${esc(n.en)}</div>
          ${backInfo(n, false)}
          <p class="muted small center">How well did you remember it?</p>
          ${gradeButtons(0)}`}`;
    } else {
      const prompt = card.mode === 'cloze'
        ? `<div class="prompt cloze">${exampleHtml(n, true)}</div><div class="muted center">${esc(n.exEn)}</div><div class="hint">(${esc(n.en)})</div>`
        : `<div class="prompt en">${esc(n.en)}</div>${n.pos === 'n' ? '<div class="hint">Include el / la</div>' : ''}`;
      if (phase === 'front') {
        const speakFirst = set().answerMode === 'speak' && V.canListen();
        body = `${tag}${prompt}
          <form class="answer" autocomplete="off">
            <div class="inrow">
              <input id="ans" lang="es" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" placeholder="Type in Spanish…" />
              ${V.canListen() ? `<button type="button" class="icon-btn mic ${speakFirst ? 'pulse' : ''}" data-act="mic" aria-label="Speak answer">🎤</button>` : ''}
            </div>
            ${isDesktop ? `<div class="accents">${'á é í ó ú ñ ü ¿ ¡'.split(' ').map((c) => `<button type="button" data-ch="${c}">${c}</button>`).join('')}</div>` : ''}
            <div id="heard" class="muted small"></div>
            <div class="actions two">
              <button type="button" class="secondary" data-act="idk">Don’t know</button>
              <button class="primary" type="submit">Check</button>
            </div>
          </form>`;
      } else {
        const r = result;
        const cls = r.level === 'empty' || r.level === 'wrong' ? 'bad' : r.grade === 2 ? 'mid' : 'good';
        const target = card.mode === 'cloze' ? n.cloze : n.es;
        body = `${tag}${prompt}
          <div class="feedback ${cls}">
            ${r.level === 'empty' ? '' : `<div class="yours">You: <span>${esc(r.given)}</span></div>`}
            <div class="msg">${esc(r.message || (r.level === 'empty' ? 'Here’s the answer:' : ''))}</div>
          </div>
          <div class="answer-es"><span>${esc(target)}</span> <button class="icon-btn spk" data-say="${esc(target)}" aria-label="Play">🔊</button></div>
          ${card.mode === 'cloze' ? `<div class="muted center small">${esc(n.es)} — ${esc(n.en)}</div>` : ''}
          ${backInfo(n, false)}
          <p class="muted small center">The suggested button is highlighted — tap any one.</p>
          ${gradeButtons(r.grade)}`;
      }
    }
    main.innerHTML = header() + `<section class="study-card">${body}</section>`;
    const inp = $('#ans');
    if (inp && isDesktop) inp.focus();
    if (inp && set().answerMode === 'speak' && V.canListen() && phase === 'front') {/* wait for tap: iOS requires a gesture */}
  }

  function check(given, alts) {
    const n = card.note;
    const target = card.mode === 'cloze' ? n.cloze : n.es;
    const accept = card.mode === 'cloze' ? [] : n.alt || [];
    const ms = Date.now() - shownAt;
    let best = null;
    for (const g of alts || [given]) {
      const r = checkAnswer(g, target, accept, ms);
      if (!best || r.grade > best.grade) best = { ...r, given: g };
    }
    result = best;
    phase = 'back';
    draw();
    say(target);
  }

  function grade(g) {
    const dur = Date.now() - shownAt;
    S.recordReview(card.id, g, dur);
    sess.n++; sess.ms += Math.min(60000, dur);
    if (g === 1) sess.again++;
    if (card.isNew) { sess.newN++; sess.sinceNew = 0; } else sess.sinceNew++;
    sess.lastId = card.id;
    next();
  }

  function finish() {
    V.speak('');
    const st = S.stats();
    const mins = Math.max(1, Math.round((Date.now() - sess.start) / 60000));
    main.innerHTML = `
      <section class="finish">
        <div class="emoji">${sess.n ? '🎉' : '✅'}</div>
        <h2>${sess.n ? '¡Muy bien!' : 'Nothing due right now'}</h2>
        ${sess.n ? `<p>${sess.n} cards in ${mins} min${sess.newN ? ` · ${sess.newN} new` : ''}${sess.n ? ` · ${Math.round(((sess.n - sess.again) / sess.n) * 100)}% remembered` : ''}</p>` : '<p class="muted">Everything is scheduled for later. Come back tomorrow.</p>'}
        <div class="streak-line">🔥 ${st.streak} day streak ${st.freezes ? ' · ' + '❄️'.repeat(st.freezes) : ''}</div>
        <div class="actions col">
          <a class="primary big-btn" href="#home">Done</a>
          <button class="secondary" data-act="more">Learn 5 more new words</button>
          <a class="secondary" href="#add">Add a word you heard</a>
        </div>
      </section>`;
    card = null;
    doSync(false);
  }

  main.onclick = (e) => {
    const sp = e.target.closest('[data-say]');
    if (sp) { say(sp.dataset.say); return; }
    const ch = e.target.closest('[data-ch]');
    if (ch) { const i = $('#ans'); const p = i.selectionStart ?? i.value.length; i.value = i.value.slice(0, p) + ch.dataset.ch + i.value.slice(i.selectionEnd ?? p); i.focus(); i.setSelectionRange(p + 1, p + 1); return; }
    const gb = e.target.closest('[data-g]');
    if (gb) { grade(+gb.dataset.g); return; }
    const a = e.target.closest('[data-act]'); if (!a) return;
    const act = a.dataset.act;
    if (act === 'reveal') { phase = 'back'; draw(); }
    if (act === 'idk') check('', ['']);
    if (act === 'conj') openConjugation(card.note);
    if (act === 'edit') openEditor(card.note.id, () => { card.note = S.noteOf(card.id); draw(); });
    if (act === 'more') { localStorage.setItem(extraNewKey(), String(extraNew() + 5)); next(); }
    if (act === 'undo') {
      const e2 = S.undoLast();
      if (e2) { sess.n = Math.max(0, sess.n - 1); toast('Undid last answer'); sess.lastId = null;
        const c = S.cardState(e2[1]); const note = S.noteOf(e2[1]);
        if (note) { card = { id: e2[1], note, c, dir: e2[1].endsWith(':r') ? 'r' : 'p', mode: e2[1].endsWith(':r') ? 'recog' : 'produce', isNew: c.phase === 'new' }; phase = 'front'; result = null; shownAt = Date.now(); draw(); } }
    }
    if (act === 'mic') {
      if (stopListen) { stopListen(); stopListen = null; a.classList.remove('rec'); return; }
      a.classList.add('rec');
      const heard = $('#heard');
      heard.textContent = 'Listening… say it in Spanish';
      stopListen = V.listen({
        onResult: (alts, fin) => {
          heard.textContent = '“' + alts[0] + '”';
          $('#ans').value = alts[0];
          if (fin) { stopListen = null; check(alts[0], alts); }
        },
        onError: (err) => { a.classList.remove('rec'); stopListen = null;
          heard.textContent = err === 'not-allowed' ? 'Microphone permission was denied. You can type instead, or use the keyboard’s 🎤 dictation.' : 'Didn’t catch that — try again or type.'; },
        onEnd: () => { a.classList.remove('rec'); stopListen = null; },
      });
    }
  };
  main.onsubmit = (e) => { e.preventDefault(); const v = $('#ans').value; check(v, [v]); };

  const onKey = (e) => {
    if (!card || e.metaKey || e.ctrlKey) return;
    if ($('#sheet').classList.contains('open')) { if (e.key === 'Escape') closeSheet(); return; }
    const typing = e.target.tagName === 'INPUT';
    if (phase === 'front' && card.mode === 'recog' && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); phase = 'back'; draw(); return; }
    if (phase === 'back') {
      if (/^[1-4]$/.test(e.key) && !typing) { grade(+e.key); return; }
      if ((e.key === 'Enter' || e.key === ' ') && card.mode !== 'recog' && result) { e.preventDefault(); grade(result.grade); }
    }
  };
  document.addEventListener('keydown', onKey);
  cleanup = () => { document.removeEventListener('keydown', onKey); main.onclick = null; main.onsubmit = null; if (stopListen) stopListen(); };
  next();
}

// ---------------- conjugation (sheet) ----------------

function conjFor(n) {
  if (!n || n.pos !== 'v') return null;
  if (Array.isArray(n.conj) && n.conj.length === 6) {
    return { forms: n.conj, irregular: irregularMask(n.es, n.conj), note: n.conjNote || '', auto: false };
  }
  const c = conjugate(n.es);
  if (!c) return null;
  return { forms: c.forms, irregular: c.irregular, note: c.gustarLike ? GUSTAR_NOTE : '', auto: true };
}

function closeSheet() { const s = $('#sheet'); s.classList.remove('open'); s.innerHTML = ''; s.onclick = null; }

function openConjugation(n) {
  const c = conjFor(n);
  if (!c) return;
  const sheet = $('#sheet');
  const row = (i) => `<tr class="${c.irregular[i] ? 'irr' : ''}">
      <th>${PERSONS[i]}</th>
      <td><button class="form" data-say="${esc(c.forms[i])}">${esc(c.forms[i])} <span class="spk-ico">🔊</span></button></td></tr>`;
  const anyIrr = c.irregular.some(Boolean);
  sheet.innerHTML = `<div class="sheet-inner conj">
    <header><div><h3>${esc(n.es)}</h3><div class="muted small">${esc(n.en)} · present tense</div></div>
      <button type="button" class="icon-btn" data-x aria-label="Close">✕</button></header>
    <table class="conj-table">${[0, 1, 2, 3, 5].map(row).join('')}</table>
    <details class="vos"><summary>vosotros (Spain only)</summary>
      <table class="conj-table">${row(4)}</table>
      <p class="muted small">Not used in Mexico. Mexicans say ustedes for “you all”, even with friends.</p></details>
    ${anyIrr ? '<p class="small"><span class="irr-key">Highlighted</span> forms don’t follow the regular pattern.</p>' : '<p class="small muted">A regular verb: every form follows the pattern.</p>'}
    ${c.note ? `<div class="note">💡 ${esc(c.note)}</div>` : ''}
    ${c.auto ? '<p class="muted small">Worked out automatically, so double-check unusual verbs.</p>' : ''}
    <p class="muted small">Tap a form to hear it.</p>
    <div class="actions"><button class="primary" data-x>Close</button></div>
  </div>`;
  sheet.classList.add('open');
  sheet.onclick = (e) => {
    if (e.target === sheet || e.target.closest('[data-x]')) return closeSheet();
    const sp = e.target.closest('[data-say]');
    if (sp) say(sp.dataset.say);
  };
}

// ---------------- card editor (sheet) ----------------

function noteForm(n) {
  return `
    <label>Spanish<input name="es" lang="es" autocapitalize="off" value="${esc(n.es)}" required></label>
    <label>English meaning<input name="en" value="${esc(n.en)}" required></label>
    <label>Type<select name="pos">${['', ...Object.keys(POS)].map((k) => `<option value="${k}" ${n.pos === k ? 'selected' : ''}>${k ? POS[k] : '—'}</option>`).join('')}</select></label>
    <label>Example sentence (Spanish)<input name="ex" lang="es" value="${esc(n.ex)}"></label>
    <label>Example translation<input name="exEn" value="${esc(n.exEn)}"></label>
    <label>Word as it appears in the example <span class="muted small">(for fill-the-gap)</span><input name="cloze" lang="es" value="${esc(n.cloze)}"></label>
    <label>Also accept <span class="muted small">(comma-separated)</span><input name="alt" lang="es" value="${esc((n.alt || []).join(', '))}"></label>
    <label>Note<textarea name="note" rows="2">${esc(n.note)}</textarea></label>`;
}

function readForm(form) {
  const f = Object.fromEntries(new FormData(form).entries());
  return { es: f.es.trim(), en: f.en.trim(), pos: f.pos, ex: f.ex.trim(), exEn: f.exEn.trim(),
    cloze: f.cloze.trim(), note: f.note.trim(), alt: f.alt.split(',').map((s) => s.trim()).filter(Boolean) };
}

function openEditor(id, after) {
  const n = store.notes.get(id);
  const sheet = $('#sheet');
  const met = store.cards.has(id + ':r');
  sheet.innerHTML = `<div class="sheet-inner"><form>
    <header><h3>Edit card</h3><button type="button" class="icon-btn" data-x>✕</button></header>
    ${noteForm(n)}
    <div class="actions two"><button type="button" class="secondary" data-x>Cancel</button><button class="primary">Save</button></div>
    <div class="actions two">
      ${!met && !n.suspended ? `<button type="button" class="secondary" data-act="prio">Learn this next</button>` : ''}
      <button type="button" class="secondary" data-act="susp">${n.suspended ? 'Unsuspend' : 'Suspend'}</button>
      ${n.src === 'user' ? `<button type="button" class="danger" data-act="del">Delete</button>` : ''}
    </div></form></div>`;
  sheet.classList.add('open');
  const close = () => { sheet.classList.remove('open'); sheet.innerHTML = ''; after && after(); };
  sheet.onclick = (e) => {
    if (e.target === sheet || e.target.closest('[data-x]')) return close();
    const a = e.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'susp') { S.setSuspended(id, !n.suspended); toast(n.suspended ? 'Unsuspended' : 'Suspended — it won’t be shown'); close(); }
    if (a.dataset.act === 'prio') { S.saveNote({ id, prio: Date.now() }); toast('It’ll come up as your next new word'); close(); }
    if (a.dataset.act === 'del' && confirm('Delete this card and its history?')) { S.deleteNote(id); toast('Deleted'); close(); }
  };
  sheet.querySelector('form').onsubmit = (e) => { e.preventDefault(); const data = readForm(e.target); if (data.es !== n.es) data.conj = null; S.saveNote({ id, ...data }); toast('Saved'); close(); };
}

// ---------------- add ----------------

function findExisting(text) {
  const t = strip(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (!t) return null;
  const bare = (s) => strip(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^(el|la|los|las) /, '');
  for (const n of S.activeNotes()) if (bare(n.es) === t.replace(/^(el|la|los|las) /, '')) return n;
  return null;
}

function add(prefill) {
  const hasKey = !!aiCfg.key;
  main.innerHTML = `
    <header class="top"><h1>Add a word</h1></header>
    <section class="card">
      <form id="ask">
        <label>Word or phrase <span class="muted small">(Spanish or English)</span>
          <input name="q" lang="es" autocapitalize="off" autocorrect="off" placeholder="e.g. platicar, ahorita, to get bored" value="${esc(prefill || '')}" required></label>
        <label>Where you heard it <span class="muted small">(optional sentence)</span>
          <input name="ctx" lang="es" autocapitalize="off" placeholder="e.g. Me gusta platicar con mis amigos"></label>
        <div id="dupe"></div>
        <div class="actions">${hasKey ? `<button class="primary big-btn">✨ Fill in with AI</button>` : `<button class="primary big-btn">Continue</button>`}</div>
        ${hasKey ? '' : `<p class="muted small">Tip: add a Claude API key in <a href="#settings">Settings</a> and the translation, example sentence and notes are filled in for you.</p>`}
      </form>
    </section>
    <section id="result"></section>
    <section class="card recent"><h3>Recently added</h3>${recentAdded()}</section>`;

  const ask = $('#ask');
  ask.q.oninput = () => {
    const n = findExisting(ask.q.value);
    $('#dupe').innerHTML = n ? `<div class="note">Already in your deck: <b>${esc(n.es)}</b> — ${esc(n.en)}.
      ${!store.cards.has(n.id + ':r') ? `<button type="button" class="link" data-prio="${n.id}">Learn it next</button>` : ''}</div>` : '';
  };
  main.onclick = (e) => {
    const p = e.target.closest('[data-prio]');
    if (p) { S.saveNote({ id: p.dataset.prio, prio: Date.now() }); toast('It’ll be your next new word'); ask.reset(); $('#dupe').innerHTML = ''; }
    const ed = e.target.closest('[data-edit]');
    if (ed) openEditor(ed.dataset.edit, () => add());
  };
  ask.onsubmit = async (e) => {
    e.preventDefault();
    const q = ask.q.value.trim(), ctx = ask.ctx.value.trim();
    let n = { es: q, en: '', pos: '', ex: ctx, exEn: '', cloze: '', note: '', alt: [] };
    const res = $('#result');
    if (hasKey) {
      res.innerHTML = `<div class="card center"><div class="spinner"></div><p class="muted">Asking Claude…</p></div>`;
      try { n = await fillWord(q, ctx); }
      catch (err) { res.innerHTML = `<div class="card note bad">${esc(err.message)}</div>`; return; }
    }
    res.innerHTML = `<form class="card" id="save"><h3>Check and save</h3>
      ${n.es ? `<div class="answer-es"><span>${esc(n.es)}</span> <button type="button" class="icon-btn spk" data-say="${esc(n.es)}">🔊</button></div>` : ''}
      ${noteForm(n)}
      <div class="actions"><button class="primary big-btn">Save card</button></div></form>`;
    res.querySelector('[data-say]')?.addEventListener('click', (ev) => say(ev.currentTarget.dataset.say));
    $('#save').onsubmit = (ev) => {
      ev.preventDefault();
      const data = readForm(ev.target);
      const dup = findExisting(data.es);
      if (dup && !confirm(`“${dup.es}” is already in your deck. Add anyway?`)) return;
      // Keep the AI's conjugation table if the word itself wasn't changed.
      const conj = data.pos === 'v' && n.conj && data.es === n.es ? { conj: n.conj, conjNote: n.conjNote || '' } : {};
      S.saveNote({ ...data, ...conj, src: 'user', prio: Date.now() });
      toast('Added — it’ll show up in your next session');
      doSync(false);
      add();
    };
    res.scrollIntoView({ behavior: 'smooth' });
  };
  cleanup = () => { main.onclick = null; };
}

function recentAdded() {
  const mine = S.activeNotes().filter((n) => n.src === 'user').sort((a, b) => (b.created || 0) - (a.created || 0)).slice(0, 8);
  if (!mine.length) return `<p class="muted small">Words you add will appear here.</p>`;
  return `<ul class="wordlist">${mine.map((n) => `<li data-edit="${n.id}"><span class="es">${esc(n.es)}</span><span class="en">${esc(n.en)}</span></li>`).join('')}</ul>`;
}

// ---------------- words ----------------

function status(n) {
  const r = store.cards.get(n.id + ':r'), p = store.cards.get(n.id + ':p');
  if (n.suspended) return ['susp', 'suspended'];
  if (!r) return ['unseen', 'not yet'];
  const cs = [r, p].filter(Boolean);
  if (cs.some((c) => c.phase !== 'review')) return ['learning', 'learning'];
  const minS = Math.min(...cs.map((c) => c.S));
  const due = Math.min(...cs.map((c) => c.due));
  const lbl = due < Date.now() ? 'due now' : formatWhen(due - Date.now());
  return [minS >= 21 && p ? 'known' : 'young', lbl];
}

function words() {
  let filter = 'met', q = '';
  main.innerHTML = `
    <header class="top"><h1>Words</h1></header>
    <input id="search" class="search" type="search" placeholder="Search Spanish or English" lang="es" autocapitalize="off">
    <div class="chips">${[['met', 'Met'], ['mine', 'Added by me'], ['learning', 'Learning'], ['known', 'Known'], ['unseen', 'Upcoming'], ['susp', 'Suspended']]
      .map(([k, l]) => `<button data-f="${k}" class="${k === filter ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div id="list"></div>`;
  const draw = () => {
    const t = strip(q).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const norm = (s) => strip(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    let list = S.activeNotes().map((n) => ({ n, st: status(n) }));
    list = list.filter(({ n, st }) => {
      if (t) return norm(n.es).includes(t) || norm(n.en).includes(t);
      if (filter === 'met') return st[0] !== 'unseen' && st[0] !== 'susp';
      if (filter === 'mine') return n.src === 'user';
      if (filter === 'known') return st[0] === 'known';
      if (filter === 'learning') return st[0] === 'learning' || st[0] === 'young';
      return st[0] === filter;
    });
    list.sort((a, b) => (b.n.prio || 0) - (a.n.prio || 0) || a.n.rank - b.n.rank);
    const total = list.length;
    list = list.slice(0, 300);
    $('#list').innerHTML = total ? `<p class="muted small">${total} word${total === 1 ? '' : 's'}${total > 300 ? ' (showing 300 — search to narrow)' : ''}</p>
      <ul class="wordlist">${list.map(({ n, st }) => `<li data-edit="${n.id}"><span class="es">${esc(n.es)}</span><span class="en">${esc(n.en)}</span><span class="pill ${st[0]}">${st[1]}</span></li>`).join('')}</ul>`
      : `<p class="muted center">${filter === 'met' && !t ? 'No words yet — start a session on the Today tab.' : 'Nothing here.'}</p>`;
  };
  $('#search').oninput = (e) => { q = e.target.value; draw(); };
  main.onclick = (e) => {
    const f = e.target.closest('[data-f]');
    if (f) { filter = f.dataset.f; $$('.chips button').forEach((b) => b.classList.toggle('on', b === f)); draw(); }
    const ed = e.target.closest('[data-edit]');
    if (ed) openEditor(ed.dataset.edit, draw);
  };
  draw();
  cleanup = () => { main.onclick = null; };
}

// ---------------- stats ----------------

function bars(values, labels, unit, hi) {
  const max = Math.max(1, ...values);
  return `<div class="bars">${values.map((v, i) => `<div class="bar ${hi === i ? 'hi' : ''}" title="${labels[i]}: ${Math.round(v * 10) / 10} ${unit}"><div style="height:${(v / max) * 100}%"></div></div>`).join('')}</div>
    <div class="bar-axis"><span>${labels[0]}</span><span>${labels[labels.length - 1]}</span></div>`;
}

function stats() {
  const st = S.stats();
  const dlabel = (k) => { const d = new Date(k + 'T12:00'); return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };
  main.innerHTML = `
    <header class="top"><h1>Progress</h1></header>
    <section class="tiles">
      <div class="tile"><b>🔥 ${st.streak}</b><span>day streak</span></div>
      <div class="tile"><b>${st.best}</b><span>best streak</span></div>
      <div class="tile"><b>${st.words}</b><span>words met</span></div>
      <div class="tile"><b>${st.known}</b><span>known (≥1 week)</span></div>
      <div class="tile"><b>${st.mature}</b><span>solid both ways (≥3 weeks)</span></div>
      <div class="tile"><b>${st.retention == null ? '–' : Math.round(st.retention * 100) + '%'}</b><span>recall, last 30 days${st.retentionN ? ` (${st.retentionN})` : ''}</span></div>
    </section>
    <section class="card"><h3>Minutes per day</h3>
      ${bars(st.last30.map((d) => d.min), st.last30.map((d) => dlabel(d.k)), 'min', 29)}
      <p class="muted small">Average on days you studied: ${st.avgMin.toFixed(1)} min</p></section>
    <section class="card"><h3>Cards reviewed per day</h3>
      ${bars(st.last30.map((d) => d.n), st.last30.map((d) => dlabel(d.k)), 'cards', 29)}</section>
    <section class="card"><h3>Coming up (next 14 days)</h3>
      ${bars(st.forecast, st.forecast.map((_, i) => (i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : `+${i}d`)), 'reviews', 0)}
      <p class="muted small">Reviews scheduled each day, before new words.</p></section>
    <section class="card"><h3>About “recall”</h3>
      <p class="small muted">The share of reviews where you remembered the word. The scheduler aims for ${Math.round(set().retention * 100)}%, so this number should hover around there. Much higher means you could learn more new words a day.</p></section>`;
}

// ---------------- settings ----------------

function settings() {
  const s = set();
  const voices = V.spanishVoices();
  main.innerHTML = `
    <header class="top"><h1>Settings</h1></header>
    <section class="card"><h3>Daily study</h3>
      <label class="inline">New words per day <input type="number" min="0" max="50" name="newPerDay" value="${s.newPerDay}"></label>
      <p class="muted small">Each new word becomes two cards (Spanish→English first, then English→Spanish on a later day). 8 a day fits about 10 minutes.</p>
      <label class="inline">Max reviews per day <input type="number" min="10" max="999" name="maxReviews" value="${s.maxReviews}"></label>
      <label class="inline">Target recall <select name="retention">
        ${[0.85, 0.88, 0.9, 0.92, 0.95].map((v) => `<option value="${v}" ${s.retention === v ? 'selected' : ''}>${Math.round(v * 100)}%${v === 0.9 ? ' (recommended)' : ''}</option>`).join('')}</select></label>
      <p class="muted small">Higher means more reviews per word; 90% is the efficient sweet spot.</p>
    </section>
    <section class="card"><h3>Answering</h3>
      <label class="inline">Answer English→Spanish by <select name="answerMode">
        <option value="type" ${s.answerMode === 'type' ? 'selected' : ''}>Typing</option>
        <option value="speak" ${s.answerMode === 'speak' ? 'selected' : ''}>Speaking</option></select></label>
      ${V.canListen() ? '' : '<p class="muted small">Speech recognition isn’t available in this browser — use the keyboard’s 🎤 dictation key instead (set the keyboard to Spanish).</p>'}
      <label class="inline">Fill-the-gap sentences <input type="checkbox" name="cloze" ${s.cloze ? 'checked' : ''}></label>
      <label class="inline">Auto-play Spanish audio <input type="checkbox" name="autoplay" ${s.autoplay ? 'checked' : ''}></label>
      <label class="inline">Voice <select name="voiceURI">
        <option value="">Automatic (Mexican if available)</option>
        ${voices.map((v) => `<option value="${esc(v.voiceURI)}" ${s.voiceURI === v.voiceURI ? 'selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`).join('')}</select></label>
      <label class="inline">Speed <input type="range" min="0.6" max="1.2" step="0.05" name="rate" value="${s.rate}"></label>
      <button class="secondary" data-act="testvoice">🔊 Test voice</button>
      <p class="muted small">On iPhone, better voices are free to download: Settings → Accessibility → Spoken Content → Voices → Spanish → Spanish (Mexico), e.g. Paulina (Enhanced).</p>
    </section>
    <section class="card"><h3>Sync between devices</h3>
      <p class="small">${syncCfg.token ? (syncState.error ? `⚠️ ${esc(syncState.error)}` : `✓ Connected${syncCfg.lastSync ? ' — last synced ' + new Date(syncCfg.lastSync).toLocaleString() : ''}`) : 'Not connected. Your progress is saved on this device only.'}</p>
      <label>GitHub token <input type="password" id="ghToken" autocomplete="off" placeholder="ghp_… or github_pat_…" value="${syncCfg.token ? '••••••••' : ''}"></label>
      <div class="actions two"><button class="primary" data-act="savegh">Save & sync now</button>${syncCfg.token ? '<button class="secondary" data-act="disconnect">Disconnect</button>' : ''}</div>
      <p class="small muted"><a href="#help">How to get a token →</a> Use the same token on every device.</p>
    </section>
    <section class="card"><h3>AI fill-in (Claude)</h3>
      <p class="small">${aiCfg.key ? '✓ Key saved on this device.' : 'Not set up. Adding words still works — you just type the details yourself.'}</p>
      <label>Claude API key <input type="password" id="aiKey" autocomplete="off" placeholder="sk-ant-…" value="${aiCfg.key ? '••••••••' : ''}"></label>
      <div class="actions two"><button class="primary" data-act="saveai">Save & test</button>${aiCfg.key ? '<button class="secondary" data-act="rmai">Remove</button>' : ''}</div>
      <p class="small muted"><a href="#help">How to get a key →</a> The key stays on this device and is only sent to Anthropic. Not synced.</p>
    </section>
    <section class="card"><h3>Daily reminder</h3>
      <p class="small">Set up a one-tap reminder with the iPhone Shortcuts app. <a href="#help">Instructions →</a></p></section>
    <section class="card"><h3>Your data</h3>
      <div class="actions two"><button class="secondary" data-act="export">Export backup</button><label class="secondary filebtn">Import backup<input type="file" accept="application/json,.json" id="importFile" hidden></label></div>
      <p class="muted small">${store.state.logs.length} reviews stored. Importing merges with what’s here — nothing is lost.</p>
      <button class="danger small" data-act="reset">Erase all progress on this device</button>
    </section>
    <p class="center small"><a href="#help">How Repaso works</a></p>`;

  main.onchange = (e) => {
    const el = e.target; if (!el.name) return;
    let v = el.type === 'checkbox' ? el.checked : el.type === 'number' || el.type === 'range' || el.name === 'retention' ? +el.value : el.value;
    if (el.type === 'number') v = Math.max(+el.min, Math.min(+el.max, v || 0));
    S.updateSettings({ [el.name]: v });
    toast('Saved');
  };
  main.onclick = async (e) => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    const act = a.dataset.act;
    if (act === 'testvoice') say('Hola, ¿cómo estás? Vamos a practicar un poquito.');
    if (act === 'savegh') {
      const v = $('#ghToken').value.trim();
      if (v && !v.startsWith('••')) syncCfg.token = v;
      if (!syncCfg.token) return toast('Paste your GitHub token first');
      a.disabled = true; a.textContent = 'Syncing…';
      const r = await sync();
      toast(r.error ? r.error : 'Synced ✓', 4000);
      settings();
    }
    if (act === 'disconnect') { syncCfg.token = ''; toast('Disconnected'); settings(); }
    if (act === 'saveai') {
      const v = $('#aiKey').value.trim();
      if (v && !v.startsWith('••')) aiCfg.key = v;
      if (!aiCfg.key) return toast('Paste your Claude API key first');
      a.disabled = true; a.textContent = 'Testing…';
      try { const c = await testKey(); toast(`Works ✓ (hola → ${c.en})`); }
      catch (err) { toast(err.message, 5000); }
      settings();
    }
    if (act === 'rmai') { aiCfg.key = ''; settings(); }
    if (act === 'export') {
      const blob = new Blob([JSON.stringify(S.exportData())], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url; link.download = `repaso-backup-${S.dayKey(Date.now())}.json`;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }
    if (act === 'reset') {
      if (confirm('Erase all progress on this device? (If sync is on, your progress is still in your GitHub gist and will come back on the next sync.)') &&
          confirm('Really erase? This cannot be undone on this device.')) { await S.resetAll(); toast('Erased'); settings(); }
    }
  };
  $('#importFile').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const d = JSON.parse(await f.text()); S.mergeRemote(d); toast('Imported ✓'); settings(); }
    catch (err) { toast('That file couldn’t be read'); }
  };
  cleanup = () => { main.onchange = null; main.onclick = null; };
}

// ---------------- help ----------------

function help() {
  const url = location.origin + location.pathname;
  main.innerHTML = `
    <header class="top"><a href="#settings" class="icon-btn">‹</a><h1>Help</h1></header>
    <section class="card prose">
      <h3>Put Repaso on your iPhone home screen</h3>
      <ol><li>Open <b>${esc(url)}</b> in <b>Safari</b>.</li>
      <li>Tap the <b>Share</b> button, then <b>Add to Home Screen</b>.</li>
      <li>Open Repaso from the home screen icon from now on. It works offline.</li></ol>
    </section>
    <section class="card prose">
      <h3>Daily reminder (Shortcuts)</h3>
      <ol><li>Open the <b>Shortcuts</b> app → <b>Automation</b> tab → <b>＋</b> → <b>Time of Day</b>.</li>
      <li>Pick a time (e.g. 8:00 am), <b>Daily</b>, and choose <b>Run Immediately</b>. Tap Next.</li>
      <li>Choose <b>New Blank Automation</b>, add the action <b>Show Notification</b> with text like “Repaso time 🇲🇽”.</li>
      <li>Add a second action <b>Open URL</b> with <b>${esc(url)}</b> — or, simpler, skip it and just tap the Repaso icon when you see the notification.</li></ol>
      <p class="small muted">Tip: pair it with something you already do daily, like your morning coffee.</p>
    </section>
    <section class="card prose">
      <h3>Sync: get a GitHub token</h3>
      <ol><li>On github.com go to <b>Settings → Developer settings → Personal access tokens → Tokens (classic)</b>.</li>
      <li><b>Generate new token (classic)</b>. Name it “Repaso”, choose <b>No expiration</b> (or a long one), and tick only the <b>gist</b> box.</li>
      <li>Copy the token and paste it into Repaso → Settings → Sync on <b>each</b> device.</li></ol>
      <p class="small muted">Your progress is stored in a private (“secret”) gist called repaso-data.json in your GitHub account. The token can only read and write gists.</p>
    </section>
    <section class="card prose">
      <h3>AI fill-in: get a Claude API key</h3>
      <ol><li>Go to <b>console.anthropic.com</b>, sign up, and add a small amount of credit (a few dollars lasts a long time — each word costs a fraction of a cent).</li>
      <li>Create an API key and paste it into Repaso → Settings → AI fill-in on each device where you add words.</li></ol>
    </section>
    <section class="card prose">
      <h3>How Repaso works</h3>
      <p><b>Scheduling (FSRS).</b> Each card has a model of how well you know it. Repaso schedules the next review for when your chance of remembering drops to your target (90%). Words you find easy get spaced out quickly; hard ones come back sooner.</p>
      <p><b>Be honest with the buttons.</b> <i>Forgot</i> = you didn’t remember it. <i>Barely</i> = you got it, but only after a real struggle. <i>Got it</i> = you remembered it. <i>Easy</i> = it came instantly. Under each button is when you’ll see the word again if you choose it. If you got it right but it felt a bit slow, that’s still <i>Got it</i>.</p>
      <p><b>Both directions.</b> You first learn to recognise a word (Spanish → English). From the next day you also practise producing it (English → Spanish), which builds much stronger memory. Once you know a word well, it sometimes appears as a fill-the-gap sentence.</p>
      <p><b>Little and often.</b> A few minutes every day beats a long session once a week. If you miss days, just do your reviews — new words are held back automatically when the review pile is big.</p>
      <p><b>Keyboard (computer):</b> Space/Enter to reveal or accept the suggested grade, 1–4 to grade.</p>
    </section>`;
}

// ---------------- boot ----------------

async function boot() {
  await S.load();
  render();
  if (syncCfg.token) doSync(false);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (syncCfg.token && Date.now() - syncCfg.lastSync > 60000) doSync(false);
      if (document.body.dataset.route === 'home') render();
    } else if (syncCfg.token) { S.saveNow(); sync(); }
  });
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
boot();
