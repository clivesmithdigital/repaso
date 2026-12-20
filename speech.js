// Text-to-speech (built-in device voices) and speech recognition.

let voices = [];
function loadVoices() { try { voices = speechSynthesis.getVoices(); } catch (e) { voices = []; } }
if ('speechSynthesis' in window) {
  loadVoices();
  speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
}

export function spanishVoices() {
  loadVoices();
  const score = (v) => (/es[-_]MX/i.test(v.lang) ? 0 : /es[-_](US|419)/i.test(v.lang) ? 1 : /es[-_](CO|AR|CL|PE)/i.test(v.lang) ? 2 : 3) +
    (/enhanced|premium|natural/i.test(v.name) ? -0.5 : 0);
  return voices.filter((v) => /^es/i.test(v.lang)).sort((a, b) => score(a) - score(b));
}

export function speak(text, { voiceURI = '', rate = 0.9 } = {}) {
  if (!('speechSynthesis' in window) || !text) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const list = spanishVoices();
  const v = list.find((x) => x.voiceURI === voiceURI) || list[0];
  if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'es-MX';
  u.rate = rate;
  speechSynthesis.speak(u);
}

export function canListen() {
  return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
}

// Listens once in Mexican Spanish. Calls onResult(alternatives[], isFinal).
export function listen({ onResult, onEnd, onError }) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { onError && onError('not-supported'); return () => {}; }
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  const rec = new SR();
  rec.lang = 'es-MX';
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 5;
  rec.onresult = (e) => {
    const res = e.results[e.results.length - 1];
    const alts = [];
    for (let i = 0; i < res.length; i++) alts.push(res[i].transcript);
    onResult && onResult(alts, res.isFinal);
  };
  rec.onerror = (e) => onError && onError(e.error || 'error');
  rec.onend = () => onEnd && onEnd();
  try { rec.start(); } catch (e) { onError && onError(String(e)); }
  return () => { try { rec.stop(); } catch (e) {} };
}

// iOS only allows speech after a user tap; call this inside a tap handler.
export function unlock() {
  if (!('speechSynthesis' in window)) return;
  try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch (e) {}
}
