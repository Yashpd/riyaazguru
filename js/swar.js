// Swar model — natural (just) intonation, all positions relative to Sa.
// Notation (Roman): S r R g G m M P d D n N
//   lowercase = komal, M = teevra Madhyam
//   mandra saptak = dot before (.N), taar saptak = apostrophe after (S')

const c = (ratio) => 1200 * Math.log2(ratio);

export const SWARS = [
  { id: 'S', short: 'Sa',        full: 'Shadja',          ratio: 1,       kind: 'achal' },
  { id: 'r', short: 'Komal Re',  full: 'Komal Rishabh',   ratio: 16 / 15, kind: 'komal' },
  { id: 'R', short: 'Re',        full: 'Rishabh',         ratio: 9 / 8,   kind: 'shuddha' },
  { id: 'g', short: 'Komal Ga',  full: 'Komal Gandhar',   ratio: 6 / 5,   kind: 'komal' },
  { id: 'G', short: 'Ga',        full: 'Gandhar',         ratio: 5 / 4,   kind: 'shuddha' },
  { id: 'm', short: 'Ma',        full: 'Madhyam',         ratio: 4 / 3,   kind: 'shuddha' },
  { id: 'M', short: 'Teevra Ma', full: 'Teevra Madhyam',  ratio: 45 / 32, kind: 'teevra' },
  { id: 'P', short: 'Pa',        full: 'Pancham',         ratio: 3 / 2,   kind: 'achal' },
  { id: 'd', short: 'Komal Dha', full: 'Komal Dhaivat',   ratio: 8 / 5,   kind: 'komal' },
  { id: 'D', short: 'Dha',       full: 'Dhaivat',         ratio: 5 / 3,   kind: 'shuddha' },
  { id: 'n', short: 'Komal Ni',  full: 'Komal Nishad',    ratio: 16 / 9,  kind: 'komal' },
  { id: 'N', short: 'Ni',        full: 'Nishad',          ratio: 15 / 8,  kind: 'shuddha' },
].map((s, i) => ({ ...s, index: i, cents: c(s.ratio) }));

export const SWAR_BY_ID = Object.fromEntries(SWARS.map((s) => [s.id, s]));

export const SHUDDHA_IDS = ['S', 'R', 'G', 'm', 'P', 'D', 'N'];
export const ALL_IDS = SWARS.map((s) => s.id);

export const SAPTAK_NAME = { '-1': 'Mandra', '0': 'Madhya', '1': 'Taar' };

export function label(swar, oct = 0) {
  const id = typeof swar === 'string' ? swar : swar.id;
  const pre = oct < 0 ? '.'.repeat(-oct) : '';
  const post = oct > 0 ? "'".repeat(oct) : '';
  return pre + id + post;
}

export function spokenName(swar, oct, style = 'full') {
  const name = style === 'short' ? swar.short : swar.full;
  if (oct < 0) return 'Mandra ' + name;
  if (oct > 0) return 'Taar ' + name;
  return name;
}

export function displayName(swar, oct) {
  const base = swar.full;
  if (oct < 0) return base + ' · mandra';
  if (oct > 0) return base + ' · taar';
  return base;
}

export const freqToCents = (saHz, f) => 1200 * Math.log2(f / saHz);
export const centsToFreq = (saHz, cents) => saHz * Math.pow(2, cents / 1200);
export const swarPos = (swar, oct) => swar.cents + 1200 * oct;

// Nearest swar (any saptak) to a position in cents above Sa.
export function nearestSwar(cents) {
  let best = null;
  for (let o = -2; o <= 2; o++) {
    for (const s of SWARS) {
      const pos = s.cents + 1200 * o;
      const dev = cents - pos;
      if (!best || Math.abs(dev) < Math.abs(best.dev)) best = { swar: s, oct: o, dev, pos };
    }
  }
  return best;
}

// Western note helpers for setting Sa
export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function noteFreq(noteIdx, octave, fineCents = 0, a4 = 440) {
  const midi = 12 * (octave + 1) + noteIdx;
  return a4 * Math.pow(2, (midi - 69) / 12 + fineCents / 1200);
}

export function freqToNote(f, a4 = 440) {
  const midiF = 69 + 12 * Math.log2(f / a4);
  const midi = Math.round(midiF);
  return {
    noteIdx: ((midi % 12) + 12) % 12,
    octave: Math.floor(midi / 12) - 1,
    cents: Math.round((midiF - midi) * 100),
  };
}

export function fmtCents(dev) {
  const r = Math.round(dev);
  return (r > 0 ? '+' : r < 0 ? '−' : '±') + Math.abs(r) + '¢';
}
