// Fills in a new card with Claude (translation, example sentence, notes).
// The API key is stored only on this device and sent only to Anthropic.

export const aiCfg = {
  get key() { return localStorage.getItem('repaso_claude_key') || ''; },
  set key(v) { v ? localStorage.setItem('repaso_claude_key', v.trim()) : localStorage.removeItem('repaso_claude_key'); },
};

const MODEL = 'claude-haiku-5-5';

const SYSTEM = `You write flashcards for an adult English speaker who is a beginner in Spanish and is learning Mexican Spanish mostly by watching beginner comprehensible-input videos.
Given a word or phrase (in Spanish or English), and sometimes the sentence where the learner heard it, return ONE flashcard as a JSON object, and nothing else, with these keys:
- "es": the Spanish headword as it should be learned. Nouns WITH their definite article ("la casa", "el agua"). Verbs in the infinitive, unless the learner clearly wants a fixed phrase. Adjectives in masculine singular. If the learner typed an inflected form (e.g. "fuimos"), use the dictionary form and mention the inflected form in "note".
- "en": a short English meaning that would prompt someone to produce exactly this Spanish word. Add a brief disambiguation in parentheses when needed, e.g. "to be (location, state)" for estar.
- "pos": one of n, v, adj, adv, pron, prep, conj, det, num, interj, phrase.
- "alt": array of other Spanish answers that should also be accepted for the English prompt (may be empty).
- "ex": a short, simple example sentence in natural Mexican Spanish (A1–A2 level, 4–10 words). If the learner gave their sentence and it is short and clear, you may use or simplify it.
- "exEn": the English translation of "ex".
- "cloze": the exact substring of "ex" that is the target word as it appears there (so it can be blanked out).
- "note": 0–2 short sentences of genuinely useful info: Mexican vs Spain usage, gender surprises, irregular forms, common collocations. Empty string if nothing useful.
- "conj": ONLY when pos is "v": the present-tense forms as an array of 6 strings [yo, tú, él/ella/usted, nosotros, vosotros, ellos/ellas/ustedes], with correct accents. If the verb is reflexive, or the card means the reflexive sense (e.g. "to wake up"), include the pronouns: ["me despierto", "te despiertas", ...]. Omit for other parts of speech.
- "conjNote": ONLY for verbs whose table alone is misleading (gustar-type verbs, weather verbs): one short sentence. Otherwise an empty string.
Use Mexican vocabulary where it differs (carro, computadora, jugo, celular, platicar, ahorita...). Output only the JSON object.`;

export async function fillWord(input, context = '') {
  if (!aiCfg.key) throw new Error('Add your Claude API key in Settings to use AI fill-in.');
  const user = `Word or phrase: ${input}` + (context ? `\nSentence where I heard it: ${context}` : '');
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': aiCfg.key,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({ model: MODEL, max_tokens: 900, system: SYSTEM, messages: [{ role: 'user', content: user }] }),
  });
  if (!r.ok) {
    let msg = `Claude API error ${r.status}`;
    try { const j = await r.json(); if (j.error && j.error.message) msg = j.error.message; } catch (e) {}
    if (r.status === 401) msg = 'Your Claude API key was rejected. Check it in Settings.';
    throw new Error(msg);
  }
  const j = await r.json();
  const text = (j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('Could not read the AI response. Try again.');
  const card = JSON.parse(m[0]);
  return {
    es: card.es || input, en: card.en || '', pos: card.pos || '', alt: Array.isArray(card.alt) ? card.alt : [],
    ex: card.ex || '', exEn: card.exEn || '', cloze: card.cloze || '', note: card.note || '',
    conj: card.pos === 'v' && Array.isArray(card.conj) && card.conj.length === 6 && card.conj.every((f) => typeof f === 'string' && f) ? card.conj : null,
    conjNote: card.conjNote || '',
  };
}

export async function testKey() {
  return fillWord('hola');
}
