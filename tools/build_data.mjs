// Merge tools/batches/batch_*.json into data/nouns.json and report problems.
// Usage: node tools/build_data.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const TOPICS = new Set(
  'people family body health food home clothes city transport travel nature animals weather time work school media money shopping society feelings ideas sport leisure measures materials objects communication'.split(' ')
);
const KEYS = ['id', 'a', 'n', 'p', 'en', 'fr', 't', 's', 'se', 'sf'];

const files = fs.readdirSync(path.join(here, 'batches')).filter((f) => /^batch_\d+\.json$/.test(f)).sort();
const all = files.flatMap((f) => JSON.parse(fs.readFileSync(path.join(here, 'batches', f), 'utf8')));
all.sort((x, y) => x.id - y.id);

const errors = [];
const warnings = [];
const seen = new Set();
all.forEach((x, i) => {
  if (x.id !== i + 1) errors.push(`id gap/dup at position ${i}: ${x.id}`);
  for (const k of KEYS) if (!(k in x)) errors.push(`${x.id} ${x.n}: missing ${k}`);
  if (!['der', 'die', 'das'].includes(x.a)) errors.push(`${x.id} ${x.n}: bad article ${x.a}`);
  if (!TOPICS.has(x.t)) errors.push(`${x.id} ${x.n}: bad topic ${x.t}`);
  if (seen.has(x.n)) errors.push(`${x.id}: duplicate noun ${x.n}`);
  seen.add(x.n);
  for (const k of ['n', 'en', 'fr', 's', 'se', 'sf']) if (typeof x[k] !== 'string' || !x[k].trim()) errors.push(`${x.id} ${x.n}: empty ${k}`);
  if (x.p !== null && (typeof x.p !== 'string' || !x.p.trim() || /^(der|die|das) /.test(x.p))) errors.push(`${x.id} ${x.n}: bad plural ${x.p}`);
  const stem = x.n.slice(0, Math.max(3, x.n.length - 2));
  if (!x.s.includes(stem)) warnings.push(`${x.id} ${x.n}: sentence may not contain noun: ${x.s}`);
});

const out = all.map((x) => Object.fromEntries(KEYS.map((k) => [k, x[k]])));
fs.mkdirSync(path.join(root, 'data'), { recursive: true });
fs.writeFileSync(path.join(root, 'data', 'nouns.json'), JSON.stringify(out));

const byA = out.reduce((m, x) => ((m[x.a] = (m[x.a] || 0) + 1), m), {});
console.log(`${out.length} nouns written · der ${byA.der} · die ${byA.die} · das ${byA.das} · no plural ${out.filter((x) => !x.p).length}`);
if (warnings.length) console.log(`warnings (${warnings.length}):\n  ` + warnings.join('\n  '));
if (errors.length) {
  console.error(`ERRORS (${errors.length}):\n  ` + errors.join('\n  '));
  process.exit(1);
}
