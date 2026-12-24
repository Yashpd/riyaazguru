// Vocal range: which swar positions an exercise may ask for.
import { SWARS, SWAR_BY_ID, swarPos, label } from './swar.js';

export const keyPos = (k) => swarPos(SWAR_BY_ID[k.id], k.oct);
export const keyLabel = (k) => label(k.id, k.oct);

// All selectable range ends, from mandra Sa up to taar-taar Sa
export function rangeOptions() {
  const out = [];
  for (let o = -1; o <= 1; o++) for (const s of SWARS) out.push({ id: s.id, oct: o, pos: swarPos(s, o), label: label(s, o), name: s.full });
  out.push({ id: 'S', oct: 2, pos: 2400, label: label('S', 2), name: 'Shadja' });
  return out;
}

export function rangeBounds(settings) {
  let lo = keyPos(settings.rangeLow);
  let hi = keyPos(settings.rangeHigh);
  if (lo > hi) [lo, hi] = [hi, lo];
  return [lo, hi];
}

export const mkNote = (swar, oct) => ({ swar, oct, pos: swarPos(swar, oct), label: label(swar, oct) });

// Every position of the given swar ids that falls inside the range.
// With stretch, also the nearest position just below and just above it.
export function swarPool(ids, settings, { stretch = false } = {}) {
  const [lo, hi] = rangeBounds(settings);
  const inside = [];
  const below = [];
  const above = [];
  for (let o = -2; o <= 2; o++) {
    for (const id of ids) {
      const n = mkNote(SWAR_BY_ID[id], o);
      if (n.pos >= lo - 0.5 && n.pos <= hi + 0.5) inside.push(n);
      else if (n.pos < lo) below.push(n);
      else above.push(n);
    }
  }
  inside.sort((a, b) => a.pos - b.pos);
  if (stretch) {
    below.sort((a, b) => b.pos - a.pos);
    above.sort((a, b) => a.pos - b.pos);
    if (below[0] && below[0].pos >= -1200) inside.unshift({ ...below[0], stretch: 'low' });
    if (above[0] && above[0].pos <= 2400) inside.push({ ...above[0], stretch: 'high' });
  }
  return inside;
}

export function poolRange(pool) {
  if (!pool.length) return [-300, 1500];
  const ps = pool.map((p) => p.pos);
  return [Math.min(...ps, 0) - 180, Math.max(...ps, 1200) + 180];
}
