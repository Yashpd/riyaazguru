// Local persistence (settings, per-swar stats, session history). Nothing leaves the device.

const K_SETTINGS = 'riyaaz.settings.v1';
const K_STATS = 'riyaaz.stats.v1';
const K_RANGE = 'riyaaz.rangestats.v1';
const K_HISTORY = 'riyaaz.history.v1';

export const DEFAULTS = {
  saNote: 0, // C
  saOct: 3,
  saFine: 0, // cents
  tolerance: 25,
  micId: '',
  threshDb: -50,
  speak: false, // screen-only prompts by default; spoken names are optional
  nameStyle: 'full',
  rangeLow: { id: 'P', oct: -1 },
  rangeHigh: { id: 'G', oct: 1 },
  drill: {
    preset: 'shuddha',
    custom: ['S', 'R', 'G', 'm', 'P', 'D', 'N'],
    strictOctave: true,
    stretch: true,
    count: 20,
    hold: 2,
    timeLimit: 7,
    reference: 'wrong',
  },
  hold: { which: 'sa', secs: 8, count: 6 },
  jumps: { mode: 'sa', thaat: 'Bilawal', count: 12 },
  meru: { thaat: 'Bilawal', size: 3, start: '0', order: 'random', count: 10 },
  alankar: { thaat: 'Bilawal', pattern: 'teen', laya: 'ladder', bpm: 60, part: 'both', click: true, reps: 1 },
  session: {
    blocks: [
      { type: 'hold', min: 3, on: true },
      { type: 'swarsthan', min: 8, on: true },
      { type: 'jumps', min: 4, on: true },
      { type: 'alankar', min: 8, on: true },
      { type: 'meru', min: 5, on: true },
    ],
  },
};

const NESTED = ['drill', 'hold', 'jumps', 'meru', 'alankar', 'session'];

function read(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export function loadSettings() {
  const s = read(K_SETTINGS, {});
  const out = { ...DEFAULTS, ...s };
  for (const k of NESTED) out[k] = { ...structuredClone(DEFAULTS[k]), ...(s[k] || {}) };
  // v3: spoken prompts were on by default before; switch everyone off once.
  if (!s.quietV3) {
    out.speak = false;
    out.quietV3 = true;
  }
  return out;
}

export const saveSettings = (s) => write(K_SETTINGS, s);

export const loadStats = () => read(K_STATS, {});
export const saveStats = (s) => write(K_STATS, s);

export function recordResult(stats, r) {
  if (r.verdict === 'silent' || r.verdict === 'skipped') return;
  const id = r.swar.id;
  const st = (stats[id] ||= { n: 0, hits: 0, sumDev: 0, sumAbs: 0, recent: [] });
  const hit = r.verdict === 'hit' ? 1 : 0;
  st.n++;
  st.hits += hit;
  if (r.verdict !== 'wrong') {
    st.sumDev += r.dev;
    st.sumAbs += Math.abs(r.dev);
    st.devN = (st.devN || 0) + 1;
  }
  st.recent.push({ h: hit, d: r.verdict === 'wrong' ? null : Math.round(r.dev) });
  if (st.recent.length > 12) st.recent.shift();
}

// Results for "stretch" swars just outside the comfortable range, keyed by label (e.g. ".M")
export const loadRangeStats = () => read(K_RANGE, {});
export function recordRangeResult(r) {
  if (r.verdict === 'silent' || r.verdict === 'skipped') return;
  const rs = loadRangeStats();
  const a = (rs[r.label] ||= []);
  a.push(r.verdict === 'hit' ? 1 : 0);
  if (a.length > 6) a.shift();
  write(K_RANGE, rs);
}
export function clearRangeStat(lbl) {
  const rs = loadRangeStats();
  delete rs[lbl];
  write(K_RANGE, rs);
}

export const loadHistory = () => read(K_HISTORY, []);

export function addHistory(entry) {
  const h = loadHistory();
  h.unshift(entry);
  write(K_HISTORY, h.slice(0, 200));
}

export function resetProgress() {
  localStorage.removeItem(K_STATS);
  localStorage.removeItem(K_HISTORY);
  localStorage.removeItem(K_RANGE);
}
