// Web Speech API wrapper: picks a German voice (preferring on-device ones so it works offline).
let voices = [];
let chosen = null;
let preferred = '';
let onChange = () => {};

export const supported = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

const normLang = (v) => (v.lang || '').replace('_', '-').toLowerCase();

function pick() {
  chosen =
    voices.find((v) => v.voiceURI === preferred) ||
    voices.find((v) => normLang(v) === 'de-de' && v.localService) ||
    voices.find((v) => normLang(v) === 'de-de') ||
    voices.find((v) => v.localService) ||
    voices[0] ||
    null;
}

function load() {
  voices = speechSynthesis.getVoices().filter((v) => /^de(-|$)/.test(normLang(v)));
  pick();
  onChange();
}

export function init(preferredURI, changed) {
  preferred = preferredURI || '';
  if (changed) onChange = changed;
  if (!supported()) return;
  load();
  speechSynthesis.addEventListener?.('voiceschanged', load);
}

export const germanVoices = () => voices;
export const currentVoice = () => chosen;

export function setPreferred(uri) {
  preferred = uri || '';
  pick();
}

/** Speak one or more German strings in sequence. Resolves when done (or after a safety timeout). */
export function speak(texts, rate = 0.9) {
  return new Promise((resolve) => {
    const list = [].concat(texts).filter(Boolean);
    if (!supported() || !list.length) return resolve();
    speechSynthesis.cancel();
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(guard);
      resolve();
    };
    const guard = setTimeout(finish, list.reduce((t, s) => t + 1200 + s.length * 90, 0));
    list.forEach((text, i) => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'de-DE';
      if (chosen) u.voice = chosen;
      u.rate = rate;
      if (i === list.length - 1) {
        u.onend = finish;
        u.onerror = finish;
      }
      speechSynthesis.speak(u);
    });
  });
}

export function stop() {
  if (supported()) speechSynthesis.cancel();
}
