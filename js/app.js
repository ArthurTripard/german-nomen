import { review, isMature, Rating } from './fsrs.js';
import * as db from './db.js';
import * as tts from './tts.js';
import { cat, setMood, floatHearts, serveShake } from './cat.js';

// ---------------------------------------------------------------- constants
const DAY = 864e5;
const ROLLOVER_HOUR = 4; // a "day" runs 04:00 → 04:00, so late-night sessions count for the same day
const RECALL_UNLOCKS_PER_DAY = 10;
const REQUEUE_GAP = 4; // failed cards come back after this many other cards
const EXTRA_BATCH = 5;
const GENDERS = ['der', 'die', 'das'];
// Auto-grading thresholds in ms: [easy below, good below]; slower correct answers are graded Hard.
const SPEED = { g: [1600, 4000], m: [2500, 7000] };

const DEFAULT_SETTINGS = {
  lang: (navigator.language || 'en').toLowerCase().startsWith('fr') ? 'fr' : 'en',
  newPerDay: 10,
  autoplay: true,
  speakSentence: false,
  autoAdvance: true,
  voiceURI: '',
  rate: 0.9,
};

const S = {
  nouns: [],
  byId: new Map(),
  cards: new Map(),
  settings: { ...DEFAULT_SETTINGS },
  stats: null,
  view: 'home',
  session: null,
};

const $app = document.getElementById('app');

// ---------------------------------------------------------------- helpers
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function shiftedDate(ts) {
  return new Date(ts - ROLLOVER_HOUR * 3600e3);
}
function keyOfDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const dayKey = (ts) => keyOfDate(shiftedDate(ts));
function dayStart(ts) {
  const d = shiftedDate(ts);
  d.setHours(ROLLOVER_HOUR, 0, 0, 0);
  return d.getTime();
}
function nextDayStart(ts, plus = 1) {
  const d = new Date(dayStart(ts));
  d.setDate(d.getDate() + plus);
  return d.getTime();
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const tr = (n) => (S.settings.lang === 'fr' ? n.fr : n.en);
const trSentence = (n) => (S.settings.lang === 'fr' ? n.sf : n.se);
const fullNoun = (n) => `${n.a} ${n.n}`;
const cardId = (nounId, k) => `${nounId}:${k}`;
const isIntroduced = (nounId) => S.cards.has(cardId(nounId, 'g'));

function newCard(nounId, k, now) {
  return { id: cardId(nounId, k), noun: nounId, k, state: 'new', due: now, s: 0, d: 0, reps: 0, lapses: 0, last: 0 };
}

function freshStats(s) {
  const base = { days: {}, acc: { der: [0, 0], die: [0, 0], das: [0, 0], m: [0, 0], r: [0, 0] }, total: 0 };
  if (!s) return base;
  return { ...base, ...s, acc: { ...base.acc, ...(s.acc || {}) } };
}

function today() {
  const k = dayKey(Date.now());
  return (S.stats.days[k] ||= { rev: 0, ok: 0, nw: 0, extra: 0, rc: 0 });
}

const saveStats = () => db.setMeta('stats', S.stats);
const saveSettings = () => db.setMeta('settings', S.settings);

function dueCards(now = Date.now()) {
  return [...S.cards.values()].filter((c) => c.due <= now);
}

function newAllowance() {
  const t = today();
  const remaining = S.nouns.length - countIntroduced();
  return Math.max(0, Math.min(remaining, S.settings.newPerDay + t.extra - t.nw));
}

function countIntroduced() {
  let n = 0;
  for (const c of S.cards.values()) if (c.k === 'g') n++;
  return n;
}

function streakInfo() {
  const days = S.stats.days;
  const active = (k) => days[k]?.rev > 0;
  const d = shiftedDate(Date.now());
  if (!active(keyOfDate(d))) d.setDate(d.getDate() - 1);
  let current = 0;
  while (active(keyOfDate(d))) {
    current++;
    d.setDate(d.getDate() - 1);
  }
  let best = 0;
  let run = 0;
  let prev = null;
  for (const k of Object.keys(days).filter(active).sort()) {
    const dt = new Date(k + 'T12:00:00');
    run = prev && Math.round((dt - prev) / DAY) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = dt;
  }
  return { current, best: Math.max(best, current) };
}

// ---------------------------------------------------------------- session building
function spreadByNoun(items) {
  // Avoid showing two cards of the same noun back to back.
  for (let i = 1; i < items.length; i++) {
    if (items[i].noun !== items[i - 1].noun) continue;
    const j = items.findIndex((x, idx) => idx > i && x.noun !== items[i - 1].noun && x.noun !== items[i + 1]?.noun);
    if (j > 0) [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

async function buildSession(extra = 0) {
  const now = Date.now();
  const t = today();
  if (extra) {
    t.extra += extra;
    await saveStats();
  }

  // 1. due reviews (gender, meaning, recall), most overdue first, lightly shuffled within the same day
  const due = dueCards(now).sort((a, b) => a.due - b.due || Math.random() - 0.5);
  const items = spreadByNoun(due.map((c) => ({ k: c.k, id: c.id, noun: c.noun })));

  // 2. unlock reverse-recall cards for words whose gender + meaning cards are both mature
  let room = Math.max(0, RECALL_UNLOCKS_PER_DAY - t.rc);
  const unlocked = [];
  for (const n of S.nouns) {
    if (!room) break;
    if (S.cards.has(cardId(n.id, 'r'))) continue;
    if (isMature(S.cards.get(cardId(n.id, 'g'))) && isMature(S.cards.get(cardId(n.id, 'm')))) {
      const c = newCard(n.id, 'r', now);
      S.cards.set(c.id, c);
      unlocked.push(c);
      room--;
    }
  }
  if (unlocked.length) {
    t.rc += unlocked.length;
    await Promise.all([db.putCards(unlocked), saveStats()]);
    items.push(...unlocked.map((c) => ({ k: 'r', id: c.id, noun: c.noun })));
  }

  // 3. new words: intro → gender card right away, meaning card a little later
  const fresh = S.nouns.filter((n) => !isIntroduced(n.id)).slice(0, newAllowance());
  const pendingMeaning = [];
  for (const n of fresh) {
    items.push({ k: 'intro', noun: n.id });
    items.push({ k: 'g', id: cardId(n.id, 'g'), noun: n.id });
    if (pendingMeaning.length) items.push(pendingMeaning.shift());
    pendingMeaning.push({ k: 'm', id: cardId(n.id, 'm'), noun: n.id });
  }
  items.push(...pendingMeaning);
  return items;
}

async function startSession(extra = 0) {
  const queue = await buildSession(extra);
  if (!queue.length) {
    S.view = 'home';
    return render();
  }
  S.session = { queue, i: 0, answered: 0, correct: 0, cur: null };
  S.view = 'session';
  showCurrent();
}

function meaningOptions(n) {
  const norm = (s) => s.toLowerCase().replace(/^(le |la |les |l'|the |a |an |to )/, '').trim();
  const words = (s) => new Set(norm(s).split(/[\s,/()]+/).filter((w) => w.length > 2));
  const target = words(tr(n));
  const usedLabels = new Set([norm(tr(n))]);
  const clashes = (x) => {
    if (usedLabels.has(norm(tr(x)))) return true;
    for (const w of words(tr(x))) if (target.has(w)) return true;
    return false;
  };
  const pools = [
    (x) => x.t === n.t && Math.abs(x.id - n.id) <= 150,
    (x) => x.t === n.t,
    (x) => Math.abs(x.id - n.id) <= 100,
    () => true,
  ];
  const picks = [];
  for (const inPool of pools) {
    for (const x of shuffle(S.nouns.filter((x) => x.id !== n.id && inPool(x)))) {
      if (picks.length >= 3) break;
      if (clashes(x)) continue;
      usedLabels.add(norm(tr(x)));
      picks.push(x);
    }
    if (picks.length >= 3) break;
  }
  return shuffle([n, ...picks]);
}

function showCurrent() {
  const ss = S.session;
  if (ss.cur?.timer) clearTimeout(ss.cur.timer);
  if (ss.i >= ss.queue.length) {
    S.view = 'done';
    return render();
  }
  const item = ss.queue[ss.i];
  const n = S.byId.get(item.noun);
  const cur = { item, phase: 'ask', t0: performance.now(), interrupted: false };

  if (item.k === 'intro') {
    cur.phase = 'intro';
    introduce(n);
  } else if (!S.cards.has(item.id)) {
    // stale item (e.g. intro skipped) — create on the fly
    const c = newCard(n.id, item.k, Date.now());
    S.cards.set(c.id, c);
    db.putCards([c]);
  }
  if (item.k === 'm') cur.options = meaningOptions(n);
  ss.cur = cur;
  render();
  if (item.k === 'intro' && S.settings.autoplay) speakNoun(n);
}

function introduce(n) {
  if (isIntroduced(n.id)) return;
  const now = Date.now();
  const cards = [newCard(n.id, 'g', now), newCard(n.id, 'm', now)];
  for (const c of cards) S.cards.set(c.id, c);
  today().nw++;
  db.putCards(cards);
  saveStats();
}

function speakNoun(n, withSentence = S.settings.speakSentence) {
  return tts.speak(withSentence ? [fullNoun(n), n.s] : [fullNoun(n)], S.settings.rate);
}

function autoGrade(ok, ms, cur, card) {
  if (!ok) return Rating.Again;
  if (cur.interrupted || ms > 30000) return Rating.Good; // app was backgrounded / user got distracted
  const [easy, good] = SPEED[cur.item.k];
  if (ms < easy && card.state === 'review') return Rating.Easy;
  if (ms < good) return Rating.Good;
  return Rating.Hard;
}

async function grade(ok, choice) {
  const ss = S.session;
  const cur = ss.cur;
  const n = S.byId.get(cur.item.noun);
  const card = S.cards.get(cur.item.id);
  const ms = Math.round(performance.now() - cur.t0);
  const g = cur.item.k === 'r' ? (ok ? Rating.Good : Rating.Again) : autoGrade(ok, ms, cur, card);
  const now = Date.now();
  const updated = review(card, g, now, dayStart);
  S.cards.set(updated.id, updated);

  ss.answered++;
  if (ok) ss.correct++;
  if (!ok) ss.queue.splice(Math.min(ss.i + 1 + REQUEUE_GAP, ss.queue.length), 0, { ...cur.item });

  const t = today();
  t.rev++;
  if (ok) t.ok++;
  S.stats.total++;
  const bucket = cur.item.k === 'g' ? n.a : cur.item.k;
  S.stats.acc[bucket][1]++;
  if (ok) S.stats.acc[bucket][0]++;

  cur.ok = ok;
  cur.choice = choice;
  cur.grade = g;

  db.putCards([updated]);
  db.addLog({ t: now, n: n.id, k: cur.item.k, g, ok, ms, choice: choice ?? null });
  saveStats();
}

async function answer(choice) {
  const cur = S.session?.cur;
  if (!cur || cur.phase !== 'ask' || cur.item.k === 'r') return;
  const n = S.byId.get(cur.item.noun);
  const ok = cur.item.k === 'g' ? choice === n.a : Number(choice) === n.id;
  await grade(ok, choice);
  cur.phase = 'feedback';
  render();
  const started = performance.now();
  const spoken = S.settings.autoplay ? speakNoun(n) : Promise.resolve();
  if (ok && S.settings.autoAdvance) {
    spoken.then(() => {
      if (S.session?.cur !== cur) return;
      const wait = Math.max(0, 1300 - (performance.now() - started)) + 250;
      cur.timer = setTimeout(() => S.session?.cur === cur && advance(), wait);
    });
  }
}

function reveal() {
  const cur = S.session?.cur;
  if (!cur || cur.item.k !== 'r' || cur.phase !== 'ask') return;
  cur.phase = 'reveal';
  render();
  if (S.settings.autoplay) speakNoun(S.byId.get(cur.item.noun));
}

async function selfGrade(arg) {
  const cur = S.session?.cur;
  if (!cur || cur.phase !== 'reveal') return;
  cur.phase = 'graded';
  await grade(arg === 'right', arg);
  advance();
}

function advance() {
  const ss = S.session;
  if (!ss?.cur || !['intro', 'feedback', 'graded'].includes(ss.cur.phase)) return;
  clearTimeout(ss.cur.timer);
  tts.stop();
  ss.i++;
  showCurrent();
}

function quitSession() {
  if (S.session?.cur?.timer) clearTimeout(S.session.cur.timer);
  tts.stop();
  S.session = null;
  S.view = 'home';
  render();
}

// ---------------------------------------------------------------- views
const ICON = {
  close: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
  speaker:
    '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/></svg>',
  learn: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><rect x="4" y="5" width="16" height="14" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 10h8M8 14h5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  stats: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M5 19V11M12 19V5M19 19v-6" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
  settings:
    '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="16" cy="7" r="2.2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="10" cy="17" r="2.2" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  hand: '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M8 13V6.5a1.5 1.5 0 013 0V12M11 11.5V4.5a1.5 1.5 0 013 0V12M14 11.5V6a1.5 1.5 0 013 0v7.5c0 4-2.5 7-6.5 7-3 0-4.5-1.5-6-4L3.2 13.3a1.5 1.5 0 012.4-1.8L8 14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  shake:
    '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M13.5 8.5L16 2.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M6 10.5c0-2.6 2.6-4.3 6-4.3s6 1.7 6 4.3z" fill="currentColor"/><path d="M7 10.5h10l-1.3 9.7a1 1 0 01-1 .8H9.3a1 1 0 01-1-.8z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M8 14h8" stroke="currentColor" stroke-width="1.5"/></svg>',
};

function tabs(active) {
  const tab = (id, label) =>
    `<button class="tab ${active === id ? 'on' : ''}" data-act="tab" data-arg="${id}">${ICON[id === 'home' ? 'learn' : id]}<span>${label}</span></button>`;
  return `<nav class="tabs">${tab('home', 'Learn')}${tab('stats', 'Stats')}${tab('settings', 'Settings')}</nav>`;
}

function greeting() {
  const h = new Date().getHours();
  if (h >= 22 || h < 4) return 'Gute Nacht';
  if (h < 11) return 'Guten Morgen';
  if (h < 18) return 'Guten Tag';
  return 'Guten Abend';
}

// The sun is up from 07:00 to 19:00 (local time); outside that the window shows the night sky.
const SUN_UP = 7;
const SUN_DOWN = 19;
function isDaytime(d = new Date()) {
  const h = d.getHours();
  return h >= SUN_UP && h < SUN_DOWN;
}

// The arched window with Grimm, shared by the home and done screens: sun and clouds by day, moon and stars by night.
// `big` centres a full sun / full moon (used on the done screen).
function skyWindow(inner, big = false) {
  const sky = isDaytime()
    ? `<span class="sun${big ? ' full' : ''}" aria-hidden="true"></span><span class="cloud c1" aria-hidden="true"></span><span class="cloud c2" aria-hidden="true"></span>`
    : `<span class="moon${big ? ' full' : ''}" aria-hidden="true"></span><span class="star s1"></span><span class="star s2"></span><span class="star s3"></span><span class="star s4"></span>`;
  return `<div class="window ${isDaytime() ? 'day' : 'night'}">${sky}${inner}</div>`;
}

// Care tools on the home window: pick the hand or the milkshake, then tap Grimm.
let catTool = 'pet';
let catTimer = 0;
const careTool = (id, label, icon) =>
  `<button class="tool" data-act="tool" data-arg="${id}" aria-pressed="${catTool === id}" aria-label="${label}" title="${label}">${icon}</button>`;

function viewHome() {
  const due = dueCards().length;
  const fresh = newAllowance();
  const learned = countIntroduced();
  const { current } = streakInfo();
  const t = today();
  const nothing = due === 0 && fresh === 0;
  const moreLeft = learned < S.nouns.length;
  const line = nothing ? `Alles erledigt${t.rev ? ` — ${t.rev} Antworten heute` : ''}.` : 'Grimm wartet schon.';
  return `
  <section class="screen home">
    <header class="brand"><span class="gem der"></span><span class="gem die"></span><span class="gem das"></span><h1>Nomen</h1>${
      canInstall() ? '<button class="install-btn" data-act="install">Install app</button>' : ''
    }</header>
    ${skyWindow(`<p class="greet" lang="de">${greeting()}. ${line}</p>
      <button class="cat-btn" data-act="pet" aria-label="${catTool === 'feed' ? 'Give Grimm a milkshake' : 'Pet Grimm the cat'}">${cat(nothing ? 'sleep' : 'idle', 'home-cat')}</button>
      <div class="cat-tools" role="group" aria-label="How to treat Grimm">${careTool('pet', 'Pet', ICON.hand)}${careTool('feed', 'Milkshake', ICON.shake)}</div>`)}
    <div class="counts">
      <div class="count"><b>${due}</b><span>to review</span></div>
      <div class="count"><b>${fresh}</b><span>new words</span></div>
    </div>
    ${
      nothing
        ? moreLeft
          ? `<button class="btn ghost xl" data-act="more">Learn ${EXTRA_BATCH} more words</button>`
          : ''
        : `<button class="btn primary xl" data-act="start">Start session</button>`
    }
    <div class="home-foot">
      <div class="meter"><i style="width:${(100 * learned) / Math.max(1, S.nouns.length)}%"></i></div>
      <p>${learned} / ${S.nouns.length} words · ${current ? `${current}-day streak` : 'no streak yet'}</p>
    </div>
  </section>`;
}

function nounBlock(n, { showSentence = true } = {}) {
  return `
    <div class="word g-${n.a}" lang="de"><span class="art">${n.a}</span> ${esc(n.n)}</div>
    <div class="plural" lang="de">${n.p ? `die ${esc(n.p)}` : '<span class="muted">no plural</span>'}</div>
    <div class="trans">${esc(tr(n))}</div>
    ${showSentence ? `<div class="sentence"><p lang="de">${esc(n.s)}</p><p class="muted">${esc(trSentence(n))}</p></div>` : ''}
    <button class="icon-btn speak" data-act="speak" aria-label="Play audio">${ICON.speaker}</button>`;
}

function viewSession() {
  const ss = S.session;
  const cur = ss.cur;
  const it = cur.item;
  const n = S.byId.get(it.noun);
  const total = ss.queue.length;
  const pct = Math.round((100 * ss.i) / Math.max(1, total));
  const top = `<div class="sbar"><button class="icon-btn" data-act="quit" aria-label="End session">${ICON.close}</button><div class="progress"><i style="width:${pct}%"></i></div><span class="left">${total - ss.i}</span></div>`;
  let stage = '';
  let answers = '';
  const feedback = cur.phase === 'feedback';
  const verdict = feedback
    ? `<div class="fb-head">${cat(cur.ok ? 'happy' : 'sad', 'fb-cat')}<div class="verdict ${cur.ok ? 'ok' : 'bad'}" lang="de">${cur.ok ? 'Richtig!' : 'Nicht ganz'}</div></div>`
    : '';
  const ornament = '<div class="orn" aria-hidden="true"><i></i><b></b><i></i></div>';

  if (it.k === 'intro') {
    stage = `<div class="kicker new">New word</div>${nounBlock(n)}`;
    answers = `<button class="btn primary xl" data-act="next">Got it</button>`;
  } else if (it.k === 'g') {
    stage = feedback
      ? `${verdict}${nounBlock(n)}`
      : `<div class="kicker" lang="de">der, die oder das?</div><div class="word" lang="de">${esc(n.n)}</div>${ornament}`;
    answers = feedback ? '' : `<div class="perch">${cat('idle', 'perch-cat')}</div>`;
    answers += `<div class="genders">${GENDERS.map((a) => {
      let cls = '';
      if (feedback) cls = a === n.a ? 'correct' : a === cur.choice ? 'wrong' : 'dim';
      return `<button class="gbtn ${a} ${cls}" data-act="answer" data-arg="${a}" ${feedback ? 'tabindex="-1"' : ''}>${a}</button>`;
    }).join('')}</div>`;
    if (feedback) answers += `<button class="btn primary" data-act="next">Continue</button>`;
  } else if (it.k === 'm') {
    stage = feedback
      ? `${verdict}${nounBlock(n)}`
      : `<div class="kicker">What does it mean?</div><div class="word" lang="de">${esc(n.n)}</div>${ornament}`;
    answers = `<div class="opts">${cur.options
      .map((o) => {
        let cls = '';
        if (feedback) cls = o.id === n.id ? 'correct' : String(o.id) === String(cur.choice) ? 'wrong' : 'dim';
        return `<button class="opt ${cls}" data-act="answer" data-arg="${o.id}">${esc(tr(o))}</button>`;
      })
      .join('')}</div>`;
    if (feedback) answers += `<button class="btn primary" data-act="next">Continue</button>`;
  } else if (it.k === 'r') {
    if (cur.phase === 'ask') {
      stage = `<div class="kicker">Say it in German — with the article</div><div class="word prompt-tr">${esc(tr(n))}</div><p class="hint muted">Think of the answer, then reveal.</p>`;
      answers = `<button class="btn primary xl" data-act="reveal">Show answer</button>`;
    } else {
      stage = `<div class="kicker">${esc(tr(n))}</div>${nounBlock(n)}`;
      answers = `<div class="grade2"><button class="btn bad xl" data-act="grade" data-arg="wrong">I was wrong</button><button class="btn good xl" data-act="grade" data-arg="right">I knew it</button></div>`;
    }
  }
  const tappable = feedback || it.k === 'intro' ? 'data-act="next"' : '';
  return `<section class="screen session kind-${it.k} phase-${cur.phase}">${top}<div class="stage" ${tappable}>${stage}</div><div class="answers">${answers}</div></section>`;
}

function viewDone() {
  const ss = S.session || { answered: 0, correct: 0 };
  const acc = ss.answered ? Math.round((100 * ss.correct) / ss.answered) : 100;
  const moreLeft = countIntroduced() < S.nouns.length;
  return `<section class="screen done">
    ${skyWindow(cat('sleep', 'done-cat'), true)}
    <div class="done-text">
      <h2 lang="de">Feierabend!</h2>
      <p>${ss.answered} answers · ${acc}% correct</p>
      <p class="muted">${streakInfo().current}-day streak</p>
    </div>
    <div class="answers">
      ${moreLeft ? `<button class="btn ghost" data-act="more">Learn ${EXTRA_BATCH} more words</button>` : ''}
      <button class="btn primary xl" data-act="home">Done</button>
    </div>
  </section>`;
}

function pct([ok, n]) {
  return n ? Math.round((100 * ok) / n) : null;
}

function viewStats() {
  const now = Date.now();
  const learned = countIntroduced();
  let mature = 0;
  for (const n of S.nouns) {
    if (isMature(S.cards.get(cardId(n.id, 'g'))) && isMature(S.cards.get(cardId(n.id, 'm')))) mature++;
  }
  const endToday = nextDayStart(now);
  const all = [...S.cards.values()];
  const dueToday = all.filter((c) => c.due < endToday).length;
  const forecast = [];
  for (let i = 1; i <= 7; i++) {
    const a = i === 1 ? -Infinity : nextDayStart(now, i - 1); // today's column includes overdue cards
    const b = nextDayStart(now, i);
    forecast.push(all.filter((c) => c.due >= a && c.due < b).length);
  }
  const maxF = Math.max(1, ...forecast);
  const { current, best } = streakInfo();
  const t = today();
  const acc = S.stats.acc;
  const bar = (label, cls, a) => {
    const p = pct(a);
    return `<div class="accrow"><span class="lbl ${cls}">${label}</span><div class="meter"><i class="${cls}" style="width:${p ?? 0}%"></i></div><span class="val">${p == null ? '—' : p + '%'}</span><span class="n muted">${a[1]}</span></div>`;
  };
  const dayNames = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  return `<section class="screen scroll stats">
    <h2>Stats</h2>
    <div class="tiles">
      <div class="tile"><b>${learned}</b><span>words</span></div>
      <div class="tile"><b>${mature}</b><span>mature</span></div>
      <div class="tile"><b>${dueToday}</b><span>due today</span></div>
      <div class="tile"><b>${current}</b><span>day streak</span></div>
    </div>
    <h3>Today</h3>
    <p class="muted today">${t.rev} reviews · ${t.rev ? Math.round((100 * t.ok) / t.rev) : 0}% correct · ${t.nw} new · best streak ${best}</p>
    <h3>Accuracy</h3>
    ${bar('der', 'der', acc.der)}${bar('die', 'die', acc.die)}${bar('das', 'das', acc.das)}
    ${bar('meaning', 'neutral', acc.m)}${bar('recall', 'neutral', acc.r)}
    <h3>Next 7 days</h3>
    <div class="forecast">${forecast
      .map((v, i) => {
        const d = new Date(nextDayStart(now, i));
        return `<div class="fcol"><span class="fv">${v}</span><div class="fbar"><i style="height:${(100 * v) / maxF}%"></i></div><span class="fd muted">${dayNames[d.getDay()]}</span></div>`;
      })
      .join('')}</div>
    <p class="muted small">${S.stats.total} reviews in total.</p>
  </section>`;
}

function devicePlatform() {
  const ua = navigator.userAgent;
  // iPadOS reports itself as a Mac, but Macs have no touch screen.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  if (/Windows/.test(ua)) return 'windows';
  if (/Macintosh/.test(ua)) return 'mac';
  return 'other';
}

// ---------------------------------------------------------------- installing the PWA
// Chromium browsers (Android, desktop) fire beforeinstallprompt, which we keep for our own Install button.
// iOS has no such API, so there the button opens a short "Share → Add to Home Screen" guide instead.
let installEvent = null;

const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const canInstall = () => !isInstalled() && (!!installEvent || devicePlatform() === 'ios');

// Re-render only screens that show the button, and only once boot has loaded the data.
const refreshInstallUI = () => S.stats && (S.view === 'home' || S.view === 'settings') && render();
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvent = e;
  refreshInstallUI();
});
window.addEventListener('appinstalled', () => {
  installEvent = null;
  refreshInstallUI();
});

async function install() {
  if (installEvent) {
    const ev = installEvent;
    await ev.prompt();
    const { outcome } = await ev.userChoice;
    if (outcome === 'accepted') installEvent = null; // the browser won't let us prompt twice with the same event
    render();
  } else if (devicePlatform() === 'ios') {
    S.sheet = 'ios-install';
    render();
  }
}

// First-launch welcome (also reachable from Settings → About Nomen). Closing it in any way marks it seen.
function viewWelcome() {
  return `<div class="sheet-backdrop" data-act="closesheet">
    <div class="sheet welcome" data-act="none" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      ${cat('idle', 'sheet-cat')}
      <h2 id="sheet-title" lang="de">Willkommen bei Nomen</h2>
      <p class="lead">Learn the 1,000 most common German nouns, article included, a few minutes a day.</p>
      <ul>
        <li><b>Every noun with its article.</b> <span class="g der" lang="de">der</span> is blue, <span class="g die" lang="de">die</span> is pink, <span class="g das" lang="de">das</span> is green, so the color sticks to the word.</li>
        <li><b>Three ways to practice.</b> Pick the article, pick the meaning, and once you know both, say the word from memory.</li>
        <li><b>Spaced repetition.</b> ${S.settings.newPerDay} new words a day (change it in Settings). Each word comes back just before you’d forget it.</li>
        <li><b>Offline and private.</b> Your progress stays on this device. Export a backup in Settings.</li>
      </ul>
      <button class="btn primary xl" data-act="closesheet">Let’s go</button>
    </div>
  </div>`;
}

function viewSheet() {
  if (S.sheet === 'welcome') return viewWelcome();
  if (S.sheet !== 'ios-install') return '';
  const share =
    '<svg viewBox="0 0 24 24" width="22" height="22" aria-label="Share"><path d="M12 3v12M7.5 7.5L12 3l4.5 4.5" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 10H6v10h12V10h-2" stroke="currentColor" stroke-width="2" fill="none" stroke-linejoin="round"/></svg>';
  return `<div class="sheet-backdrop" data-act="closesheet">
    <div class="sheet" data-act="none" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <h2 id="sheet-title">Install Nomen</h2>
      <ol>
        <li>Tap the Share button <span class="share-ic">${share}</span> in the browser bar.</li>
        <li>Scroll down and choose <b>Add to Home Screen</b>.</li>
        <li>Tap <b>Add</b>. Nomen then opens full screen and works offline.</li>
      </ol>
      <button class="btn primary" data-act="closesheet">Got it</button>
    </div>
  </div>`;
}

function voiceInstallHint() {
  switch (devicePlatform()) {
    case 'ios':
      return 'Install one in Settings → Accessibility → Spoken Content → Voices → German.';
    case 'android':
      // The menu path differs between phone makers; searching Settings for "text-to-speech" always finds it.
      return 'Search your phone’s Settings for “Text-to-speech”, tap the gear next to Speech Services by Google, then Install voice data → German.';
    case 'windows':
      return 'Install one in Settings → Time &amp; language → Speech → Add voices → German.';
    case 'mac':
      return 'Install one in System Settings → Accessibility → Spoken Content → System voice → Manage Voices → German.';
    default:
      return 'Install one in your device’s text-to-speech settings.';
  }
}

function viewSettings() {
  const st = S.settings;
  const voices = tts.germanVoices();
  const cv = tts.currentVoice();
  const toggle = (key, label, sub = '') =>
    `<label class="row"><span><b>${label}</b>${sub ? `<small class="muted">${sub}</small>` : ''}</span><input type="checkbox" class="switch" data-set="${key}" ${st[key] ? 'checked' : ''}></label>`;
  return `<section class="screen scroll settings">
    <header class="page-head"><h2>Settings</h2><button class="btn ghost small" data-act="about">About</button></header>
    ${
      canInstall()
        ? `<div class="group"><div class="row"><span><b>Install the app</b><small class="muted">Adds Nomen to your home screen. It opens full screen and works offline.</small></span><button class="btn primary small" data-act="install">Install</button></div></div>`
        : ''
    }
    <div class="group">
      <div class="row"><span><b>Translations</b></span>
        <div class="seg">
          <button class="${st.lang === 'en' ? 'on' : ''}" data-act="lang" data-arg="en">English</button>
          <button class="${st.lang === 'fr' ? 'on' : ''}" data-act="lang" data-arg="fr">Français</button>
        </div>
      </div>
      <div class="row"><span><b>New words per day</b></span>
        <div class="stepper">
          <button data-act="step" data-arg="-5" aria-label="Fewer">−</button><output>${st.newPerDay}</output><button data-act="step" data-arg="5" aria-label="More">+</button>
        </div>
      </div>
    </div>
    <div class="group">
      ${toggle('autoplay', 'Audio after answering')}
      ${toggle('speakSentence', 'Read the example sentence')}
      ${toggle('autoAdvance', 'Auto-continue when correct')}
      <div class="row col">
        <div class="rate"><b>Voice</b><input type="range" min="0.6" max="1.2" step="0.05" value="${st.rate}" data-set="rate" aria-label="Speech speed"><button class="btn ghost small" data-act="testvoice">Test</button></div>
        ${
          !tts.supported()
            ? '<small class="warn">Speech is not supported in this browser.</small>'
            : voices.length
              ? `<select data-set="voiceURI" aria-label="German voice">${voices
                  .map((v) => `<option value="${esc(v.voiceURI)}" ${cv && cv.voiceURI === v.voiceURI ? 'selected' : ''}>${esc(v.name)} (${esc(v.lang)})${v.localService ? '' : ' · online'}</option>`)
                  .join('')}</select>`
              : `<details class="voice-help"><summary><span class="warn">No German voice found.</span> How to add one</summary><small class="muted">${voiceInstallHint()}</small></details>`
        }
      </div>
    </div>
    <div class="group">
      <div class="row col"><span><b>Progress</b><small class="muted">Saved only on this device. Export a backup now and then.</small></span>
        <div class="three"><button class="btn ghost" data-act="export">Export</button><button class="btn ghost" data-act="import">Import</button><button class="btn bad" data-act="reset">Reset</button></div>
        <input type="file" id="import-file" accept="application/json,.json" hidden>
      </div>
    </div>
    ${
      isInstalled() || canInstall()
        ? ''
        : '<p class="muted small center">Tip: use your browser’s “Install app” or “Add to Home Screen” menu item to install Nomen. It works fully offline.</p>'
    }
  </section>`;
}

function render() {
  let html;
  switch (S.view) {
    case 'session':
      html = viewSession();
      break;
    case 'done':
      html = viewDone();
      break;
    case 'stats':
      html = viewStats() + tabs('stats');
      break;
    case 'settings':
      html = viewSettings() + tabs('settings');
      break;
    default:
      html = viewHome() + tabs('home');
  }
  $app.innerHTML = html + viewSheet();
  $app.dataset.view = S.view;
}

// ---------------------------------------------------------------- backup
async function exportProgress() {
  const log = await db.getAll('log');
  const data = {
    app: 'nomen',
    version: 1,
    exported: new Date().toISOString(),
    cards: [...S.cards.values()],
    meta: { settings: S.settings, stats: S.stats },
    log,
  };
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const name = `nomen-backup-${dayKey(Date.now())}.json`;
  const file = new File([blob], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] }) && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
    try {
      await navigator.share({ files: [file], title: 'Nomen backup' });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}

async function importProgress(file) {
  if (!file) return;
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    return alert('That file is not valid JSON.');
  }
  if (data?.app !== 'nomen' || !Array.isArray(data.cards)) return alert('That does not look like a Nomen backup.');
  if (!confirm(`Replace your current progress with this backup (${data.cards.length} cards, ${data.exported?.slice(0, 10) || 'unknown date'})?`)) return;
  await db.replaceAll({ cards: data.cards, meta: data.meta || {}, log: data.log || [] });
  await loadState();
  tts.setPreferred(S.settings.voiceURI);
  S.view = 'home';
  render();
  alert('Backup restored.');
}

async function resetProgress() {
  if (!confirm('Delete all progress on this device? This cannot be undone (unless you exported a backup).')) return;
  await db.replaceAll({ cards: [], meta: { settings: S.settings }, log: [] });
  await loadState();
  render();
}

// ---------------------------------------------------------------- events
const actions = {
  start: () => startSession(0),
  more: () => startSession(EXTRA_BATCH),
  home: () => {
    S.session = null;
    S.view = 'home';
    render();
  },
  quit: quitSession,
  install,
  about: () => {
    S.sheet = 'welcome';
    render();
  },
  closesheet: () => {
    if (S.sheet === 'welcome') db.setMeta('welcomed', true).catch(() => {});
    S.sheet = null;
    render();
  },
  tool: (arg, el) => {
    catTool = arg;
    el.parentElement.querySelectorAll('.tool').forEach((b) => b.setAttribute('aria-pressed', String(b === el)));
    $app.querySelector('.cat-btn')?.setAttribute('aria-label', arg === 'feed' ? 'Give Grimm a milkshake' : 'Pet Grimm the cat');
  },
  pet: (arg, el) => {
    // Tap Grimm with the selected tool: pet him or hand him a milkshake. Either way he's happy and hearts float up.
    const stage = el.closest('.window');
    const catEl = el.querySelector('.cat');
    const feeding = catTool === 'feed';
    if (feeding && !serveShake(stage, catEl)) return; // one milkshake at a time
    if (!el.dataset.mood) el.dataset.mood = el.querySelector('.gc-root').getAttribute('class').replace('gc-root gc-', '');
    setMood(el, 'happy');
    floatHearts(stage, catEl, feeding ? 7 : 4, feeding ? 500 : 0);
    const greet = stage.querySelector('.greet');
    if (greet) {
      greet.dataset.text ??= greet.textContent;
      greet.textContent = feeding ? 'Mmh, ein Milchshake! Lecker.' : 'Grimm schnurrt zufrieden.';
    }
    clearTimeout(catTimer);
    catTimer = setTimeout(() => {
      setMood(el, el.dataset.mood);
      delete el.dataset.mood;
      if (greet) {
        greet.textContent = greet.dataset.text;
        delete greet.dataset.text;
      }
    }, feeding ? 3400 : 2400);
  },
  next: advance,
  answer: (arg) => answer(arg),
  reveal,
  grade: (arg) => selfGrade(arg),
  speak: () => {
    const n = S.byId.get(S.session?.cur?.item.noun);
    if (n) speakNoun(n, true);
  },
  tab: (arg) => {
    S.view = arg;
    render();
  },
  lang: (arg) => setSetting('lang', arg),
  step: (arg) => setSetting('newPerDay', Math.max(0, Math.min(50, S.settings.newPerDay + Number(arg)))),
  testvoice: () => tts.speak(['der Bahnhof', 'Der Zug fährt um acht Uhr ab.'], S.settings.rate),
  export: exportProgress,
  import: () => document.getElementById('import-file')?.click(),
  reset: resetProgress,
};

function setSetting(key, value) {
  S.settings[key] = value;
  if (key === 'voiceURI') tts.setPreferred(value);
  saveSettings();
  render();
}

$app.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  // The speaker button sits inside the tappable feedback stage; don't advance when replaying audio.
  if (el.dataset.act === 'next' && e.target.closest('[data-act="speak"]')) return;
  e.stopPropagation();
  actions[el.dataset.act]?.(el.dataset.arg, el, e);
});

$app.addEventListener('change', (e) => {
  const el = e.target;
  if (el.id === 'import-file') return importProgress(el.files[0]);
  if (!el.dataset.set) return;
  const v = el.type === 'checkbox' ? el.checked : el.type === 'range' ? Number(el.value) : el.value;
  setSetting(el.dataset.set, v);
});

document.addEventListener('keydown', (e) => {
  if (S.sheet && e.key === 'Escape') return actions.closesheet();
  if (S.view !== 'session' || !S.session?.cur || e.metaKey || e.ctrlKey) return;
  const cur = S.session.cur;
  const k = e.key;
  if (k === 'Escape') return quitSession();
  if ((k === 'Enter' || k === ' ') && ['intro', 'feedback'].includes(cur.phase)) {
    e.preventDefault();
    return advance();
  }
  if (cur.phase === 'ask' && cur.item.k === 'g' && '123'.includes(k)) return answer(GENDERS[Number(k) - 1]);
  if (cur.phase === 'ask' && cur.item.k === 'm' && '1234'.includes(k)) return answer(String(cur.options[Number(k) - 1].id));
  if (cur.phase === 'ask' && cur.item.k === 'r' && (k === 'Enter' || k === ' ')) {
    e.preventDefault();
    return reveal();
  }
  if (cur.phase === 'reveal' && (k === '1' || k === '2')) return selfGrade(k === '2' ? 'right' : 'wrong');
});

document.addEventListener('visibilitychange', () => {
  const cur = S.session?.cur;
  if (document.hidden && cur?.phase === 'ask') cur.interrupted = true;
  if (!document.hidden && S.view === 'home') render(); // refresh due counts after a day change
});

// ---------------------------------------------------------------- boot
async function loadState() {
  const [cards, settings, stats] = await Promise.all([db.getAll('cards'), db.getMeta('settings'), db.getMeta('stats')]);
  S.cards = new Map(cards.map((c) => [c.id, c]));
  S.settings = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  S.stats = freshStats(stats);
}

async function boot() {
  try {
    const [nouns] = await Promise.all([fetch('data/nouns.json').then((r) => r.json()), loadState()]);
    S.nouns = nouns;
    S.byId = new Map(nouns.map((n) => [n.id, n]));
  } catch (err) {
    $app.innerHTML = `<section class="screen"><div class="stage"><p>Could not load the app data.</p><p class="muted small">${esc(err.message)}</p></div></section>`;
    return;
  }
  tts.init(S.settings.voiceURI, () => S.view === 'settings' && render());
  navigator.storage?.persist?.();
  if (!(await db.getMeta('welcomed').catch(() => true))) S.sheet = 'welcome';
  render();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

// The service worker says a newer version is cached: offer a reload. Lives outside #app so renders keep it;
// CSS hides it during a session so a reload can't cut a session short.
function showUpdateBar() {
  if (document.querySelector('.update-bar')) return;
  const bar = document.createElement('div');
  bar.className = 'update-bar';
  bar.setAttribute('role', 'status');
  bar.innerHTML = `<span>A new version of Nomen is ready.</span>
    <button class="update-go" type="button">Reload</button>
    <button class="update-x" type="button" aria-label="Dismiss">${ICON.close}</button>`;
  bar.querySelector('.update-go').addEventListener('click', () => location.reload());
  bar.querySelector('.update-x').addEventListener('click', () => bar.remove());
  document.body.append(bar);
}
navigator.serviceWorker?.addEventListener('message', (e) => {
  if (e.data?.type === 'update-ready') showUpdateBar();
});

boot();
