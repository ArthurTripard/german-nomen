// FSRS-5 scheduler (default parameters), day-granular, with same-day short-term updates.
// Reference: https://github.com/open-spaced-repetition/fsrs4anki/wiki/The-Algorithm

const W = [
  0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192,
  1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621,
];
const DECAY = -0.5;
const FACTOR = 19 / 81;
const DAY = 864e5;

export const Rating = { Again: 1, Hard: 2, Good: 3, Easy: 4 };
export const DESIRED_RETENTION = 0.9;
export const MAX_INTERVAL_DAYS = 3650;
// A card counts as "mature" once its stability (≈ interval at 90% retention) reaches this many days.
export const MATURE_DAYS = 21;

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

export function retrievability(elapsedDays, s) {
  return Math.pow(1 + (FACTOR * elapsedDays) / s, DECAY);
}

export function intervalDays(s, r = DESIRED_RETENTION) {
  return (s / FACTOR) * (Math.pow(r, 1 / DECAY) - 1);
}

const initStability = (g) => W[g - 1];
const initDifficulty = (g) => clamp(W[4] - Math.exp(W[5] * (g - 1)) + 1, 1, 10);

function nextDifficulty(d, g) {
  const delta = -W[6] * (g - 3);
  const damped = d + (delta * (10 - d)) / 9;
  return clamp(W[7] * initDifficulty(4) + (1 - W[7]) * damped, 1, 10);
}

function stabilityAfterSuccess(d, s, r, g) {
  const hard = g === Rating.Hard ? W[15] : 1;
  const easy = g === Rating.Easy ? W[16] : 1;
  return s * (Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) * hard * easy + 1);
}

function stabilityAfterFailure(d, s, r) {
  const sf = W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r));
  return Math.min(sf, s);
}

const shortTermStability = (s, g) => s * Math.exp(W[17] * (g - 3 + W[18]));

function fuzz(ivl) {
  if (ivl < 3) return ivl;
  const spread = Math.max(1, ivl * 0.05);
  return ivl + (Math.random() * 2 - 1) * spread;
}

/**
 * Apply a rating to a card and return the updated copy.
 * card: { state: 'new'|'learning'|'review', s, d, reps, lapses, last, due }
 * dayStartFn(ts) returns the timestamp at which the learner's day containing ts begins.
 */
export function review(card, g, now, dayStartFn) {
  const c = { ...card };
  if (c.state === 'new') {
    c.s = initStability(g);
    c.d = initDifficulty(g);
  } else {
    const elapsed = (now - c.last) / DAY;
    const oldD = c.d;
    if (elapsed < 1) {
      c.s = shortTermStability(c.s, g);
    } else {
      const r = retrievability(elapsed, c.s);
      c.s = g === Rating.Again ? stabilityAfterFailure(oldD, c.s, r) : stabilityAfterSuccess(oldD, c.s, r, g);
    }
    c.d = nextDifficulty(oldD, g);
    if (g === Rating.Again && c.state === 'review') c.lapses = (c.lapses || 0) + 1;
  }
  c.s = Math.max(0.1, c.s);
  c.reps = (c.reps || 0) + 1;
  c.last = now;

  if (g === Rating.Again) {
    // Comes back within the same session; if the session ends first, it is due right away next time.
    c.state = 'learning';
    c.due = now;
    c.ivl = 0;
  } else {
    c.state = 'review';
    const ivl = clamp(Math.round(fuzz(intervalDays(c.s))), 1, MAX_INTERVAL_DAYS);
    c.ivl = ivl;
    const start = dayStartFn(now);
    const d = new Date(start);
    d.setDate(d.getDate() + ivl);
    c.due = d.getTime();
  }
  return c;
}

export const isMature = (c) => !!c && c.state === 'review' && c.s >= MATURE_DAYS;
