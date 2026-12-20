// Checks a typed or spoken Spanish answer and suggests a grade.

const ARTICLES = ['el', 'la', 'los', 'las', 'un', 'una'];

export function strip(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[¿?¡!.,;:"“”«»()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
const noAccents = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function lev(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

function splitArticle(s) {
  const parts = s.split(' ');
  if (parts.length > 1 && ARTICLES.includes(parts[0])) return [parts[0], parts.slice(1).join(' ')];
  return ['', s];
}

// Expand "el/la estudiante", "bueno, buena" etc. into separate accepted answers.
export function candidates(answer, alts = []) {
  const out = new Set();
  for (const raw of [answer, ...alts]) {
    if (!raw) continue;
    for (const piece of String(raw).split(/[,;]|\s\/\s/)) {
      const p = strip(piece);
      if (!p) continue;
      const m = p.match(/^(el|la|los|las)\/(el|la|los|las) (.+)$/);
      if (m) { out.add(m[1] + ' ' + m[3]); out.add(m[2] + ' ' + m[3]); } else out.add(p);
    }
  }
  return [...out];
}

// result: { level: 'exact'|'accent'|'noarticle'|'article'|'close'|'wrong'|'empty', grade, message, best }
export function checkAnswer(given, answer, alts = [], ms = 0) {
  const g = strip(given);
  if (!g) return { level: 'empty', grade: 1, message: '' };
  const cands = candidates(answer, alts);
  let best = null;
  const rank = { exact: 0, accent: 1, noarticle: 2, article: 3, close: 4, wrong: 5 };
  for (const c of cands) {
    const r = compare(g, c);
    if (!best || rank[r.level] < rank[best.level]) best = { ...r, best: c };
  }
  const grade = { exact: ms && ms < 3500 ? 4 : 3, accent: 3, noarticle: 3, article: 2, close: 2, wrong: 1 }[best.level];
  return { ...best, grade };
}

function compare(g, c) {
  if (g === c) return { level: 'exact', message: '¡Perfecto!' };
  const [ga, gw] = splitArticle(g);
  const [ca, cw] = splitArticle(c);
  if (noAccents(g) === noAccents(c)) return { level: 'accent', message: 'Correct — check the accents.' };
  if (ca && !ga && noAccents(gw) === noAccents(cw)) return { level: 'noarticle', message: `Correct — remember it's “${ca} ${cw}”.` };
  if (ca && ga && ga !== ca && noAccents(gw) === noAccents(cw)) return { level: 'article', message: `Almost — it's “${ca}”, not “${ga}”.` };
  const a = noAccents(ca && !ga ? cw : c), b = noAccents(g);
  const d = lev(a, b);
  const tol = a.length <= 4 ? 0 : a.length <= 7 ? 1 : 2;
  if (d <= tol) return { level: 'close', message: 'Very close — small spelling slip.' };
  return { level: 'wrong', message: 'Not quite.' };
}
