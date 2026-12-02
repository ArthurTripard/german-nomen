// Generate the PWA icons (Grimm the black cat in a gold-rimmed gothic arch under a crescent moon)
// as PNGs with no dependencies: shapes are signed-distance functions, supersampled for anti-aliasing.
// Usage: node tools/make_icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'icons');
fs.mkdirSync(out, { recursive: true });

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const C = {
  bg: hex('#120E17'),
  window: hex('#211A2A'),
  gold: hex('#E0B35E'),
  moon: hex('#F2E8D5'),
  fur: hex('#0A080D'),
  rim: hex('#54476A'),
  inner: hex('#4A2A40'),
  eye: hex('#F2C14E'),
  eyeRing: hex('#A97A22'),
  light: hex('#FFF7E8'),
  nose: hex('#D98A9C'),
  whisker: hex('#7A6C8A'),
};

// ---------------------------------------------------------------- PNG encoding
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------- signed distances (unit coordinates, negative = inside)
const circle = (x, y, cx, cy, r) => Math.hypot(x - cx, y - cy) - r;
// Approximate ellipse distance; good enough for edges and thin rims.
const ellipse = (x, y, cx, cy, rx, ry) => (Math.hypot((x - cx) / rx, (y - cy) / ry) - 1) * Math.min(rx, ry);
const box = (x, y, cx, cy, hw, hh, r = 0) => {
  const qx = Math.abs(x - cx) - hw + r;
  const qy = Math.abs(y - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};
function triangle(x, y, [ax, ay], [bx, by], [cx, cy]) {
  const e = [[bx - ax, by - ay], [cx - bx, cy - by], [ax - cx, ay - cy]];
  const v = [[x - ax, y - ay], [x - bx, y - by], [x - cx, y - cy]];
  const s = Math.sign(e[0][0] * e[2][1] - e[0][1] * e[2][0]);
  let d = Infinity;
  let inside = Infinity;
  for (let i = 0; i < 3; i++) {
    const [ex, ey] = e[i];
    const [vx, vy] = v[i];
    const t = Math.min(1, Math.max(0, (vx * ex + vy * ey) / (ex * ex + ey * ey)));
    d = Math.min(d, Math.hypot(vx - ex * t, vy - ey * t));
    inside = Math.min(inside, s * (vx * ey - vy * ex));
  }
  return inside > 0 ? -d : d;
}
function segment(x, y, ax, ay, bx, by, w) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - ax - dx * t, y - ay - dy * t) - w / 2;
}
const union = (...ds) => Math.min(...ds);
const cut = (a, b) => Math.max(a, -b);

// ---------------------------------------------------------------- the picture
// arch: round top, straight sides (sharp where they meet the circle), slightly rounded bottom corners
const windowShape = (x, y) =>
  union(circle(x, y, 0.5, 0.44, 0.32), box(x, y, 0.5, 0.6, 0.32, 0.16), box(x, y, 0.5, 0.77, 0.32, 0.17, 0.03));
const earL = [[0.285, 0.58], [0.305, 0.345], [0.455, 0.47]];
const earR = [[0.715, 0.58], [0.695, 0.345], [0.545, 0.47]];
const earInL = [[0.315, 0.535], [0.325, 0.4], [0.415, 0.475]];
const earInR = [[0.685, 0.535], [0.675, 0.4], [0.585, 0.475]];
const head = (x, y) => ellipse(x, y, 0.5, 0.665, 0.25, 0.205);
const body = (x, y) => ellipse(x, y, 0.5, 1.0, 0.31, 0.17);
const catShape = (x, y) => union(head(x, y), body(x, y), triangle(x, y, ...earL), triangle(x, y, ...earR));
const WHISKERS = [
  [0.33, 0.745, 0.17, 0.725],
  [0.33, 0.77, 0.165, 0.79],
  [0.67, 0.745, 0.83, 0.725],
  [0.67, 0.77, 0.835, 0.79],
];

/** Colour at a point of the artwork (unit square), or null for the plain background. */
function paint(x, y) {
  const win = windowShape(x, y);
  const RIM = 0.016;
  if (win > RIM) return null;
  if (win > 0) return C.gold;
  let col = C.window;

  // crescent moon and stars
  if (cut(circle(x, y, 0.5, 0.245, 0.062), circle(x, y, 0.528, 0.228, 0.056)) <= 0) col = C.moon;
  for (const [sx, sy] of [[0.335, 0.27], [0.67, 0.29], [0.26, 0.43], [0.745, 0.42]]) {
    if (circle(x, y, sx, sy, 0.0075) <= 0) col = C.moon;
  }

  // Grimm, clipped to the window
  const d = catShape(x, y);
  if (d <= 0) {
    col = d > -0.013 ? C.rim : C.fur;
    // the rim only traces the outer silhouette: ears and body merge into the head without seams
    if (head(x, y) <= 0 && (triangle(x, y, ...earL) <= 0 || triangle(x, y, ...earR) <= 0)) col = C.fur;
    if (head(x, y) <= 0 && body(x, y) <= 0) col = C.fur;
    if (triangle(x, y, ...earInL) <= 0 || triangle(x, y, ...earInR) <= 0) col = C.inner;
    for (const [ex] of [[0.405], [0.595]]) {
      const eye = ellipse(x, y, ex, 0.655, 0.058, 0.064);
      if (eye <= 0) col = eye > -0.008 ? C.eyeRing : C.eye;
      if (ellipse(x, y, ex, 0.655, 0.016, 0.05) <= 0) col = C.fur;
      if (circle(x, y, ex + 0.022, 0.628, 0.013) <= 0) col = C.light;
      if (circle(x, y, ex - 0.017, 0.685, 0.0065) <= 0) col = C.light;
    }
    if (triangle(x, y, [0.476, 0.735], [0.524, 0.735], [0.5, 0.762]) <= 0.004) col = C.nose;
  }
  for (const w of WHISKERS) if (segment(x, y, ...w, 0.007) <= 0) col = C.whisker;
  return col;
}

function render(size, { corner, scale }) {
  const SS = 5;
  const buf = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = (px + (sx + 0.5) / SS) / size;
          const y = (py + (sy + 0.5) / SS) / size;
          if (corner > 0 && box(x, y, 0.5, 0.5, 0.5, 0.5, corner) > 0) continue;
          // the artwork is drawn in a unit square, scaled about the centre (maskable icons need a safe margin)
          const col = paint(0.5 + (x - 0.5) / scale, 0.5 + (y - 0.5) / scale) || C.bg;
          r += col[0];
          g += col[1];
          b += col[2];
          a += 255;
        }
      }
      const o = (py * size + px) * 4;
      const cov = a / 255;
      buf[o] = cov ? r / cov : 0;
      buf[o + 1] = cov ? g / cov : 0;
      buf[o + 2] = cov ? b / cov : 0;
      buf[o + 3] = a / (SS * SS);
    }
  }
  return png(size, buf);
}

fs.writeFileSync(path.join(out, 'icon-192.png'), render(192, { corner: 0.22, scale: 0.92 }));
fs.writeFileSync(path.join(out, 'icon-512.png'), render(512, { corner: 0.22, scale: 0.92 }));
fs.writeFileSync(path.join(out, 'maskable-512.png'), render(512, { corner: 0, scale: 0.74 }));
fs.writeFileSync(path.join(out, 'apple-touch-icon.png'), render(180, { corner: 0, scale: 0.92 }));
console.log('icons written to', out);
