// FSRS-5 scheduler (Free Spaced Repetition Scheduler).
// Model: Jarrett Ye et al., open-spaced-repetition. Default parameters are the
// published FSRS-5 defaults, fitted on hundreds of millions of Anki reviews.
//
// A card's memory is described by:
//   S  stability: days until recall probability falls to 90%
//   D  difficulty: 1 (easy) .. 10 (hard)
// Ratings: 1 Again, 2 Hard, 3 Good, 4 Easy.

export const DEFAULT_W = [
  0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575,
  0.1192, 1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621,
];

const DECAY = -0.5;
const FACTOR = 19 / 81; // makes R(S, S) = 0.9
const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;

// Short learning steps for brand-new words, then hand over to FSRS.
const LEARN_STEPS = [1 * MIN, 10 * MIN];
const RELEARN_STEPS = [10 * MIN];

export function retrievability(elapsedDays, S) {
  return Math.pow(1 + (FACTOR * Math.max(0, elapsedDays)) / S, DECAY);
}

export function intervalDays(S, retention) {
  return (S / FACTOR) * (Math.pow(retention, 1 / DECAY) - 1);
}

const clampD = (d) => Math.min(10, Math.max(1, d));

function initS(w, g) { return Math.max(w[g - 1], 0.1); }
function initD(w, g) { return clampD(w[4] - Math.exp(w[5] * (g - 1)) + 1); }

function nextD(w, D, g) {
  const delta = -w[6] * (g - 3);
  const damped = D + (delta * (10 - D)) / 9; // linear damping
  const target = w[4] - Math.exp(w[5] * 3) + 1; // D0(Easy), mean reversion target
  return clampD(w[7] * target + (1 - w[7]) * damped);
}

function recallS(w, D, S, R, g) {
  const hard = g === 2 ? w[15] : 1;
  const easy = g === 4 ? w[16] : 1;
  return S * (1 + Math.exp(w[8]) * (11 - D) * Math.pow(S, -w[9]) *
    (Math.exp(w[10] * (1 - R)) - 1) * hard * easy);
}

function forgetS(w, D, S, R) {
  const sf = w[11] * Math.pow(D, -w[12]) * (Math.pow(S + 1, w[13]) - 1) *
    Math.exp(w[14] * (1 - R));
  return Math.min(sf, S / Math.exp(w[17] * w[18]));
}

function shortTermS(w, S, g) {
  return S * Math.exp(w[17] * (g - 3 + w[18]));
}

// Small deterministic fuzz so cards added together don't stay clumped forever.
function fuzz(ivl, seed) {
  if (ivl < 3) return ivl;
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  const u = ((h >>> 0) % 10000) / 10000; // 0..1
  const spread = Math.max(1, Math.round(ivl * 0.05));
  return ivl + Math.round((u * 2 - 1) * spread);
}

export function newCard() {
  return { phase: 'new', S: 0, D: 0, last: 0, due: 0, step: 0, reps: 0, lapses: 0 };
}

// Memory update only (S, D), no phase/due logic.
function memoryAfter(w, card, g, now) {
  if (card.phase === 'new') return { S: initS(w, g), D: initD(w, g) };
  const elapsed = (now - card.last) / DAY;
  const D = nextD(w, card.D, g);
  if (elapsed < 1) return { S: Math.max(0.01, shortTermS(w, card.S, g)), D };
  const R = retrievability(elapsed, card.S);
  const S = g === 1 ? forgetS(w, card.D, card.S, R) : recallS(w, card.D, card.S, R, g);
  return { S: Math.max(0.01, S), D };
}

// Returns the four possible next states [again, hard, good, easy].
export function preview(card, now, opts = {}) {
  const w = opts.w || DEFAULT_W;
  const retention = opts.retention || 0.9;
  const maxIvl = opts.maxIvl || 3650;
  const seed = (opts.seed || '') + ':' + now;
  const out = [];
  const reviewIvl = [];

  for (let g = 1; g <= 4; g++) {
    const mem = memoryAfter(w, card, g, now);
    const next = { ...card, ...mem, last: now, reps: card.reps + 1 };
    let ivlDays = null; // null = short step (minutes)

    if (card.phase === 'new' || card.phase === 'learning') {
      const step = card.phase === 'new' ? 0 : card.step;
      if (g === 1) { next.phase = 'learning'; next.step = 0; next.due = now + LEARN_STEPS[0]; }
      else if (g === 2) {
        next.phase = 'learning'; next.step = step;
        const d = step === 0 ? (LEARN_STEPS[0] + (LEARN_STEPS[1] || LEARN_STEPS[0] * 2)) / 2 : LEARN_STEPS[step];
        next.due = now + d;
      } else if (g === 3 && step + 1 < LEARN_STEPS.length) {
        next.phase = 'learning'; next.step = step + 1; next.due = now + LEARN_STEPS[step + 1];
      } else { next.phase = 'review'; next.step = 0; ivlDays = true; }
    } else if (card.phase === 'relearning') {
      if (g <= 2) { next.phase = 'relearning'; next.step = 0; next.due = now + RELEARN_STEPS[0]; }
      else { next.phase = 'review'; ivlDays = true; }
    } else { // review
      if (g === 1) { next.phase = 'relearning'; next.step = 0; next.lapses = card.lapses + 1; next.due = now + RELEARN_STEPS[0]; }
      else { next.phase = 'review'; ivlDays = true; }
    }

    if (ivlDays) {
      let ivl = Math.round(intervalDays(next.S, retention));
      ivl = Math.min(maxIvl, Math.max(1, fuzz(ivl, seed + g)));
      reviewIvl[g] = ivl;
    }
    out.push(next);
  }

  // Keep intervals ordered: hard <= good < easy (for review-phase outcomes).
  if (reviewIvl[2] && reviewIvl[3] && reviewIvl[2] > reviewIvl[3]) reviewIvl[2] = reviewIvl[3];
  if (reviewIvl[3] && reviewIvl[4] && reviewIvl[4] <= reviewIvl[3]) reviewIvl[4] = Math.min(maxIvl, reviewIvl[3] + 1);
  if (card.phase === 'review' && reviewIvl[3] && reviewIvl[2] && reviewIvl[3] <= reviewIvl[2]) reviewIvl[3] = reviewIvl[2] + 1;

  for (let g = 2; g <= 4; g++) {
    if (reviewIvl[g]) { out[g - 1].due = now + reviewIvl[g] * DAY; out[g - 1].ivl = reviewIvl[g]; }
  }
  return out;
}

export function review(card, g, now, opts) {
  return preview(card, now, opts)[g - 1];
}

// A plain-English length of time: "10 min", "3 hours", "1 day", "2 weeks", "4 months", "1.5 years".
export function formatDuration(ms) {
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const m = ms / MIN;
  if (m < 60) return Math.max(1, Math.round(m)) + ' min';
  const h = m / 60;
  if (h < 23.5) return plural(Math.round(h), 'hour');
  const d = Math.round(ms / DAY);
  if (d < 14) return plural(d, 'day');
  if (d < 56) return plural(Math.round(d / 7), 'week');
  if (d < 365) return plural(Math.round(d / 30.4), 'month');
  const y = Math.round((d / 365) * 2) / 2;
  return y === 1 ? '1 year' : `${y} years`;
}

// When a card comes back: "in 10 min", "tomorrow", "in 3 days".
export function formatWhen(ms) {
  if (ms >= 20 * 3600 * 1000 && Math.round(ms / DAY) === 1) return 'tomorrow';
  return 'in ' + formatDuration(ms);
}

export const CONST = { MIN, DAY };
