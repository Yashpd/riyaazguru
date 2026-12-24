// Exercise material: thaats, alankar patterns, merukhand permutations.
import { SWAR_BY_ID } from './swar.js';
import { mkNote } from './range.js';

export const THAATS = {
  Bilawal: ['S', 'R', 'G', 'm', 'P', 'D', 'N'],
  Kalyan: ['S', 'R', 'G', 'M', 'P', 'D', 'N'],
  Khamaj: ['S', 'R', 'G', 'm', 'P', 'D', 'n'],
  Kafi: ['S', 'R', 'g', 'm', 'P', 'D', 'n'],
  Asavari: ['S', 'R', 'g', 'm', 'P', 'd', 'n'],
  Bhairavi: ['S', 'r', 'g', 'm', 'P', 'd', 'n'],
  Bhairav: ['S', 'r', 'G', 'm', 'P', 'd', 'N'],
  Purvi: ['S', 'r', 'G', 'M', 'P', 'd', 'N'],
  Marwa: ['S', 'r', 'G', 'M', 'P', 'D', 'N'],
  Todi: ['S', 'r', 'g', 'M', 'P', 'd', 'N'],
};

export function degreeNote(scale, d) {
  const oct = Math.floor(d / 7);
  const id = scale[((d % 7) + 7) % 7];
  return mkNote(SWAR_BY_ID[id], oct);
}

export const ALANKARS = [
  { id: 'sapaat', name: 'Sapaat', hint: 'S R G m P D N S\'', pat: [0] },
  { id: 'do', name: 'Pairs', hint: 'SR RG Gm …', pat: [0, 1] },
  { id: 'teen', name: 'Threes', hint: 'SRG RGm GmP …', pat: [0, 1, 2] },
  { id: 'chaar', name: 'Fours', hint: 'SRGm RGmP …', pat: [0, 1, 2, 3] },
  { id: 'paanch', name: 'Fives', hint: 'SRGmP RGmPD …', pat: [0, 1, 2, 3, 4] },
  { id: 'thirds', name: 'Leaps', hint: 'SG Rm GP …', pat: [0, 2] },
  { id: 'srgr', name: 'Turn', hint: 'SRGR RGmG …', pat: [0, 1, 2, 1] },
  { id: 'srgs', name: 'Return', hint: 'SRGS RGmR …', pat: [0, 1, 2, 0] },
  { id: 'sgrm', name: 'Zigzag', hint: 'SGRm RmGP …', pat: [0, 2, 1, 3] },
  { id: 'double', name: 'Doubled', hint: 'SS RR GG …', pat: [0, 0] },
];
export const ALANKAR_BY_ID = Object.fromEntries(ALANKARS.map((a) => [a.id, a]));

export const LAYAS = {
  thah: { npb: 1, name: 'Thah' },
  dugun: { npb: 2, name: 'Dugun' },
  tigun: { npb: 3, name: 'Tigun' },
  chaugun: { npb: 4, name: 'Chaugun' },
};

// Arohi climbs S → S', avrohi mirrors it S' → S. Each note gets group/part tags for display.
export function alankarNotes(scale, pat, part = 'both') {
  const mx = Math.max(...pat);
  const out = [];
  let g = 0;
  if (part !== 'avrohi') {
    for (let s = 0; s + mx <= 7; s++, g++) for (const p of pat) out.push({ ...degreeNote(scale, s + p), group: g, part: 'arohi' });
  }
  if (part !== 'arohi') {
    for (let s = 0; s + mx <= 7; s++, g++) for (const p of pat) out.push({ ...degreeNote(scale, 7 - s - p), group: g, part: 'avrohi' });
  }
  return out;
}

export function permutations(arr) {
  if (arr.length <= 1) return [arr.slice()];
  const out = [];
  arr.forEach((x, i) => {
    const rest = [...arr.slice(0, i), ...arr.slice(i + 1)];
    for (const p of permutations(rest)) out.push([x, ...p]);
  });
  return out;
}

export function shuffle(a) {
  const b = a.slice();
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}
