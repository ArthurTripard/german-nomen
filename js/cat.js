// Grimm, the mascot: an inline SVG black cat. Moods: idle | happy | sad | sleep.
// Shapes for every mood are always present; the gc-<mood> class on the root shows the right ones,
// and the animations (gc-* rules) live in css/styles.css.
const FUR = '#0A080D';
const RIM = '#54476A';
const DETAIL = '#7A6C8A';
const SHADE = '#2A2232';
const INNER = '#4A2A40';
const EYE = '#F2C14E';
const PINK = '#D98A9C';
const LIGHT = '#FFF7E8';

const TAIL_DOWN = 'M134 184 C 170 192, 188 166, 179 140 C 175 128, 163 125, 165 136';
const TAIL_UP = 'M136 178 C 168 170, 182 124, 168 84 C 164 74, 154 76, 158 86';

const tail = (d) =>
  `<path d="${d}" fill="none" stroke="${RIM}" stroke-width="18" stroke-linecap="round"/>` +
  `<path d="${d}" fill="none" stroke="${FUR}" stroke-width="13" stroke-linecap="round"/>`;

const SVG_BODY = `
<ellipse class="gc-shadow" cx="100" cy="192" rx="60" ry="6" fill="#000" opacity="0.4"/>
<g class="gc-hop">
  <g class="gc-tail-down gc-not-happy">${tail(TAIL_DOWN)}</g>
  <g class="gc-tail-up gc-only-happy">${tail(TAIL_UP)}</g>
  <g class="gc-breathe">
    <path d="M62 190 C 52 160, 62 122, 100 118 C 138 122, 148 160, 138 190 Z" fill="${FUR}" stroke="${RIM}" stroke-width="2.5"/>
    <path d="M86 126 L91 138 L95 131 L100 142 L105 131 L109 138 L114 126 Q100 133 86 126 Z" fill="#221A29"/>
    <path d="M68 172 Q 70 152 86 150 M132 172 Q 130 152 114 150" fill="none" stroke="${SHADE}" stroke-width="2" stroke-linecap="round"/>
    <ellipse cx="85" cy="188" rx="13" ry="7" fill="${FUR}" stroke="${RIM}" stroke-width="2"/>
    <ellipse cx="115" cy="188" rx="13" ry="7" fill="${FUR}" stroke="${RIM}" stroke-width="2"/>
    <path d="M81 185 L81 191 M89 185 L89 191 M111 185 L111 191 M119 185 L119 191" stroke="${SHADE}" stroke-width="1.5" stroke-linecap="round"/>
  </g>
  <g class="gc-headpose"><g class="gc-headbob">
    <g class="gc-ear-l">
      <path d="M58 74 Q 54 42 64 26 Q 69 20 74 25 Q 88 38 98 52 Z" fill="${FUR}" stroke="${RIM}" stroke-width="2.5" stroke-linejoin="round"/>
      <path d="M65 62 Q 64 42 69 33 Q 79 42 88 52 Z" fill="${INNER}"/>
      <path d="M68 54 L75 47 M70 60 L80 53" stroke="${DETAIL}" stroke-width="1.2" stroke-linecap="round"/>
    </g>
    <g class="gc-ear-r">
      <path d="M142 74 Q 146 42 136 26 Q 131 20 126 25 Q 112 38 102 52 Z" fill="${FUR}" stroke="${RIM}" stroke-width="2.5" stroke-linejoin="round"/>
      <path d="M135 62 Q 136 42 131 33 Q 121 42 112 52 Z" fill="${INNER}"/>
      <path d="M132 54 L125 47 M130 60 L120 53" stroke="${DETAIL}" stroke-width="1.2" stroke-linecap="round"/>
    </g>
    <path d="M100 44 C 128 44, 148 62, 148 84 C 148 92, 146 98, 142 102 L 150 106 L 138 108 L 142 114 L 128 116 C 120 122, 110 124, 100 124 C 90 124, 80 122, 72 116 L 58 114 L 62 108 L 50 106 L 58 102 C 54 98, 52 92, 52 84 C 52 62, 72 44, 100 44 Z" fill="${FUR}" stroke="${RIM}" stroke-width="2.5" stroke-linejoin="round"/>
    <g class="gc-eyes gc-not-happy gc-not-sleep">
      <ellipse cx="80" cy="86" rx="11" ry="12" fill="${EYE}" stroke="#A97A22" stroke-width="1.5"/>
      <ellipse cx="120" cy="86" rx="11" ry="12" fill="${EYE}" stroke="#A97A22" stroke-width="1.5"/>
      <ellipse class="gc-pupil" cx="80" cy="86" rx="3" ry="9" fill="${FUR}"/>
      <ellipse class="gc-pupil" cx="120" cy="86" rx="3" ry="9" fill="${FUR}"/>
      <circle cx="84" cy="81" r="2.4" fill="${LIGHT}"/>
      <circle cx="124" cy="81" r="2.4" fill="${LIGHT}"/>
      <circle cx="77" cy="91" r="1.2" fill="${LIGHT}" opacity="0.7"/>
      <circle cx="117" cy="91" r="1.2" fill="${LIGHT}" opacity="0.7"/>
      <g class="gc-only-sad" fill="${LIGHT}">
        <circle cx="83.5" cy="80.5" r="3.4"/>
        <circle cx="123.5" cy="80.5" r="3.4"/>
        <circle cx="76.5" cy="91" r="1.8" opacity="0.8"/>
        <circle cx="116.5" cy="91" r="1.8" opacity="0.8"/>
      </g>
    </g>
    <path class="gc-only-sad" d="M68 72 L88 66 M132 72 L112 66" stroke="${DETAIL}" stroke-width="3" stroke-linecap="round"/>
    <path class="gc-only-happy" d="M70 89 Q80 76 90 89 M110 89 Q120 76 130 89" fill="none" stroke="${EYE}" stroke-width="4.5" stroke-linecap="round"/>
    <path class="gc-only-sleep" d="M70 86 Q80 94 90 86 M110 86 Q120 94 130 86" fill="none" stroke="${DETAIL}" stroke-width="3" stroke-linecap="round"/>
    <g class="gc-only-happy" fill="${PINK}" opacity="0.45">
      <ellipse cx="68" cy="104" rx="8" ry="4.5"/>
      <ellipse cx="132" cy="104" rx="8" ry="4.5"/>
    </g>
    <path d="M95 99 Q100 97 105 99 Q102 104 100 105 Q98 104 95 99 Z" fill="${PINK}"/>
    <path class="gc-not-happy gc-not-sad" d="M100 105 Q96 111 91 108 M100 105 Q104 111 109 108" fill="none" stroke="${DETAIL}" stroke-width="2" stroke-linecap="round"/>
    <g class="gc-only-happy">
      <path d="M91 107 Q100 121 109 107 Z" fill="${INNER}" stroke="${DETAIL}" stroke-width="1.5" stroke-linejoin="round"/>
      <path d="M95.5 112.5 Q100 119 104.5 112.5 Q100 110.5 95.5 112.5 Z" fill="${PINK}"/>
    </g>
    <path class="gc-only-sad" d="M93 113 Q100 107 107 113" fill="none" stroke="${DETAIL}" stroke-width="2" stroke-linecap="round"/>
    <g class="gc-only-sad"><path class="gc-tear" d="M72 98 Q 68.5 104 72 106.5 Q 75.5 104 72 98 Z" fill="#93B1FF"/></g>
    <path d="M66 100 Q52 96 38 96 M66 104 Q52 104 36 108 M66 108 Q54 111 42 116 M134 100 Q148 96 162 96 M134 104 Q148 104 164 108 M134 108 Q146 111 158 116" fill="none" stroke="${DETAIL}" stroke-width="1.3" stroke-linecap="round"/>
  </g></g>
</g>
<g class="gc-only-happy" fill="#E0B35E">
  <path class="gc-spark" d="M38 30 L41 39 L50 42 L41 45 L38 54 L35 45 L26 42 L35 39 Z"/>
  <path class="gc-spark gc-spark2" d="M168 46 L170.5 53.5 L178 56 L170.5 58.5 L168 66 L165.5 58.5 L158 56 L165.5 53.5 Z"/>
  <path class="gc-spark gc-spark3" d="M28 112 L30 117 L35 119 L30 121 L28 126 L26 121 L21 119 L26 117 Z"/>
</g>
<g class="gc-only-sleep" fill="#B3A8B8" font-family="'Grenze Gotisch', serif" font-weight="700" font-size="22">
  <text class="gc-z" x="140" y="64">z</text>
  <text class="gc-z gc-z2" x="150" y="50">z</text>
  <text class="gc-z gc-z3" x="160" y="36">z</text>
</g>`;

export const MOODS = ['idle', 'happy', 'sad', 'sleep'];

/** Grimm as an HTML string. `cls` sizes it (see .cat rules in styles.css). Decorative, so hidden from screen readers. */
export function cat(mood = 'idle', cls = '') {
  const m = MOODS.includes(mood) ? mood : 'idle';
  return `<span class="cat ${cls}" aria-hidden="true"><svg viewBox="0 0 200 200" focusable="false"><g class="gc-root gc-${m}">${SVG_BODY}</g></svg></span>`;
}

/** Switch a rendered cat to another mood (restarts that mood's animations). */
export function setMood(el, mood) {
  el?.querySelector('.gc-root')?.setAttribute('class', `gc-root gc-${mood}`);
}

// ---------------------------------------------------------------- care effects (home screen)
const HEART =
  '<svg viewBox="0 0 24 24" focusable="false"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.8 4.5c2.2 0 3.7 1.2 5.2 3 1.5-1.8 3-3 5.2-3 3.8 0 5.9 3.9 4.4 7.3C19.5 16.4 12 21 12 21z"/></svg>';

const CUP = 'M12 32 H48 L43 84 Q42 88 38 88 H22 Q18 88 17 84 Z';
const SHAKE = `<svg viewBox="0 0 60 90" focusable="false">
  <defs><clipPath id="shake-cup"><path d="${CUP}"/></clipPath></defs>
  <path d="M34 50 L47 3" stroke="#93B1FF" stroke-width="4.5" stroke-linecap="round"/>
  <g clip-path="url(#shake-cup)"><rect class="shake-milk" x="0" y="30" width="60" height="60" fill="${PINK}"/></g>
  <path d="${CUP}" fill="none" stroke="${LIGHT}" stroke-opacity="0.6" stroke-width="2" stroke-linejoin="round"/>
  <g class="shake-top">
    <path d="M9 33 C 9 24 18 19 30 19 C 42 19 51 24 51 33 Z" fill="${LIGHT}"/>
    <circle cx="30" cy="16" r="5" fill="#B4325A"/>
  </g>
</svg>`;

const box = (stage, catEl) => {
  const s = stage.getBoundingClientRect();
  const c = catEl.getBoundingClientRect();
  return { s, c, x: c.left - s.left, y: c.top - s.top };
};

/** Float `n` hearts up out of the cat. `stage` is the positioned element to draw them in. */
export function floatHearts(stage, catEl, n = 5, delay = 0) {
  const { c, x, y } = box(stage, catEl);
  for (let i = 0; i < n; i++) {
    const h = document.createElement('span');
    const size = 16 + Math.random() * 14;
    const wait = delay + i * 140;
    h.className = `heart${i % 3 === 2 ? ' gold' : ''}`;
    h.setAttribute('aria-hidden', 'true');
    h.innerHTML = HEART;
    h.style.cssText =
      `left:${x + c.width / 2 + (Math.random() - 0.5) * c.width * 0.6 - size / 2}px;` +
      `top:${y + c.height * (0.15 + Math.random() * 0.2)}px;width:${size}px;height:${size}px;` +
      `--drift:${(Math.random() - 0.5) * 50}px;--tilt:${(Math.random() - 0.5) * 36}deg;animation-delay:${wait}ms`;
    stage.append(h);
    setTimeout(() => h.remove(), 2000 + wait);
  }
}

/** Set a milkshake down by the cat's front paws; it drains, then fades. Returns false if one is already out. */
export function serveShake(stage, catEl) {
  if (stage.querySelector('.shake')) return false;
  const { s, c, x } = box(stage, catEl);
  const w = c.width * 0.26;
  const el = document.createElement('span');
  el.className = 'shake';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = SHAKE;
  el.style.cssText = `width:${w}px;height:${w * 1.5}px;left:${x + c.width * 0.28 - w}px;bottom:${s.bottom - c.bottom + c.height * 0.03}px`;
  stage.append(el);
  setTimeout(() => el.remove(), 3400);
  return true;
}
