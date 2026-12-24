import { AudioEngine } from './audio.js';
import { Ladder } from './ladder.js';
import { createRiyaaz } from './riyaaz-ui.js';
import { SWARS, NOTE_NAMES, noteFreq, freqToNote, freqToCents, nearestSwar, label, fmtCents } from './swar.js';
import { rangeOptions, keyPos, keyLabel } from './range.js';
import { median } from './drill.js';
import { loadSettings, saveSettings, loadStats, saveStats, loadHistory, resetProgress } from './store.js';

const $ = (id) => document.getElementById(id);
const TEST = new URLSearchParams(location.search).has('test');

let settings = loadSettings();
let stats = loadStats();
const engine = new AudioEngine();
let listener = null; // temporary frame consumer (Sa detection, range measuring)
let levelDb = -100;
const recentFree = [];

const saHz = () => noteFreq(settings.saNote, settings.saOct, settings.saFine);
const toDb = (r) => 20 * Math.log10(r + 1e-9);
const isVoiced = (fr) => fr.f > 0 && fr.c >= 0.8 && toDb(fr.r) >= settings.threshDb;
const persist = () => saveSettings(settings);
const saLabel = () => NOTE_NAMES[settings.saNote] + settings.saOct + (settings.saFine ? ` ${settings.saFine > 0 ? '+' : ''}${settings.saFine}¢` : '');

const freeLadder = new Ladder($('freeCanvas'));
freeLadder.setRange(-550, 1450);

const ctx = {
  engine,
  get settings() { return settings; },
  get stats() { return stats; },
  saHz,
  isVoiced,
  persist,
  saveStats: () => saveStats(stats),
  toast,
  showTab,
  setNeedle,
  saLabel,
  onRangeChanged: () => { syncRangeUI(); riyaaz.refresh(); },
};
const riyaaz = createRiyaaz(ctx);

// ---------------- audio frames ----------------
engine.on((fr) => {
  levelDb = toDb(fr.r);
  const v = isVoiced(fr);
  const cents = v ? freqToCents(saHz(), fr.f) : null;
  freeLadder.push(fr.t, cents);
  if (v) {
    recentFree.push({ t: fr.t, c: cents });
    if (recentFree.length > 6) recentFree.shift();
  }
  riyaaz.feed(fr, cents);
  if (listener) listener(fr, v, cents);
});

// ---------------- render loop ----------------
function frame() {
  const now = engine.now();
  const active = document.querySelector('.tab.active')?.id;
  if (active === 'tab-free') {
    freeLadder.tol = settings.tolerance;
    freeLadder.draw(now);
    updateFreeReadout(now);
  } else if (active === 'tab-riyaaz') riyaaz.frame(now);
  const pct = Math.max(0, Math.min(100, ((levelDb + 80) / 70) * 100));
  $('meterFill').style.width = pct + '%';
  requestAnimationFrame(frame);
}

function updateFreeReadout(now) {
  const last = recentFree[recentFree.length - 1];
  if (!last || now - last.t > 0.18) {
    $('freeSwar').textContent = '–';
    $('freeCents').textContent = '';
    $('freeHz').textContent = '';
    $('freeNeedle').classList.add('hidden-mark');
    return;
  }
  const cs = recentFree.map((r) => r.c).sort((a, b) => a - b);
  const c = cs[cs.length >> 1];
  const n = nearestSwar(c);
  $('freeSwar').textContent = label(n.swar, n.oct);
  const ok = Math.abs(n.dev) <= settings.tolerance;
  $('freeCents').innerHTML = `<span class="${ok ? 'okc' : n.dev > 0 ? 'pos' : 'neg'}">${fmtCents(n.dev)}</span> <span class="muted">${n.swar.full}</span>`;
  $('freeHz').textContent = (saHz() * Math.pow(2, c / 1200)).toFixed(1) + ' Hz';
  setNeedle($('freeNeedle'), n.dev);
}

function setNeedle(el, dev) {
  el.classList.remove('hidden-mark');
  const tol = settings.tolerance;
  const zone = el.querySelector('.needle-zone');
  zone.style.left = 50 - tol + '%';
  zone.style.right = 50 - tol + '%';
  el.querySelector('.needle-mark').style.left = 50 + Math.max(-50, Math.min(50, dev)) + '%';
}

// ---------------- tabs ----------------
$('tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tab]');
  if (b) showTab(b.dataset.tab);
});
function showTab(name) {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === 'tab-' + name));
  if (name === 'progress') renderProgress();
  if (name === 'riyaaz') riyaaz.refresh();
  requestAnimationFrame(() => freeLadder.resize());
}
$('saChip').onclick = () => showTab('settings');

// ---------------- start overlay ----------------
$('startMic').onclick = async () => {
  $('startErr').textContent = '';
  try {
    await engine.start({ deviceId: settings.micId, test: TEST });
    $('startOverlay').style.display = 'none';
    refreshMics();
    if (TEST) toast('Test mode: synthetic voice (window.__test)');
  } catch (err) {
    console.error(err);
    $('startErr').textContent =
      err.name === 'NotAllowedError'
        ? 'Microphone permission was blocked. Allow it in the address bar, then try again.'
        : 'Could not start audio: ' + err.message;
  }
};

// ---------------- settings ----------------
function initSettingsUI() {
  $('saNote').innerHTML = NOTE_NAMES.map((n, i) => `<option value="${i}">${n}</option>`).join('');
  $('saNote').value = settings.saNote;
  $('saOct').value = settings.saOct;
  $('saFine').value = settings.saFine;
  const onSa = () => {
    settings.saNote = +$('saNote').value;
    settings.saOct = +$('saOct').value;
    settings.saFine = Math.max(-50, Math.min(50, +$('saFine').value || 0));
    persist();
    updateSa();
  };
  $('saNote').onchange = onSa;
  $('saOct').onchange = onSa;
  $('saFine').onchange = onSa;

  $('thresh').value = settings.threshDb;
  const onThresh = () => {
    settings.threshDb = +$('thresh').value;
    $('threshVal').textContent = settings.threshDb + ' dB';
    $('meterThresh').style.left = Math.max(0, Math.min(100, ((settings.threshDb + 80) / 70) * 100)) + '%';
    persist();
  };
  $('thresh').oninput = onThresh;
  onThresh();

  $('speakOn').checked = settings.speak;
  $('speakOn').onchange = () => { settings.speak = $('speakOn').checked; persist(); };
  $('nameStyle').value = settings.nameStyle;
  $('nameStyle').onchange = () => { settings.nameStyle = $('nameStyle').value; persist(); };

  $('micSel').onchange = async () => {
    settings.micId = $('micSel').value;
    persist();
    try { await engine.switchMic(settings.micId); toast('Microphone switched'); } catch (e) { toast('Could not switch mic: ' + e.message); }
  };

  const opts = rangeOptions();
  const html = opts.map((o) => `<option value="${o.id}|${o.oct}">${o.label}  (${o.name}${o.oct < 0 ? ', mandra' : o.oct > 0 ? ', taar' : ''})</option>`).join('');
  $('rangeLow').innerHTML = html;
  $('rangeHigh').innerHTML = html;
  const onRange = (which) => () => {
    const [id, oct] = $(which).value.split('|');
    settings[which] = { id, oct: +oct };
    if (keyPos(settings.rangeLow) > keyPos(settings.rangeHigh)) {
      [settings.rangeLow, settings.rangeHigh] = [settings.rangeHigh, settings.rangeLow];
    }
    persist();
    ctx.onRangeChanged();
  };
  $('rangeLow').onchange = onRange('rangeLow');
  $('rangeHigh').onchange = onRange('rangeHigh');
  $('measureRange').onclick = measureRange;
  syncRangeUI();

  $('detectSa').onclick = startDetectSa;
  updateSa();
}

function syncRangeUI() {
  $('rangeLow').value = `${settings.rangeLow.id}|${settings.rangeLow.oct}`;
  $('rangeHigh').value = `${settings.rangeHigh.id}|${settings.rangeHigh.oct}`;
}

function updateSa() {
  const name = saLabel();
  $('saChipText').textContent = name;
  $('saInfo').textContent = `Sa = ${name} · ${saHz().toFixed(2)} Hz`;
}

async function refreshMics() {
  const mics = await engine.listMics();
  $('micSel').innerHTML =
    `<option value="">System default</option>` +
    mics.map((m, i) => `<option value="${m.deviceId}">${m.label || 'Microphone ' + (i + 1)}</option>`).join('');
  $('micSel').value = mics.some((m) => m.deviceId === settings.micId) ? settings.micId : '';
}

// Collects a steady held note: resolves with the median of ~`need` seconds of voicing.
function captureHeld({ need = 2.5, skip = 0.4, timeout = 15, waitSilence = 0 } = {}) {
  return new Promise((resolve) => {
    const vals = [];
    let first = null, quietSince = null, ready = waitSilence === 0;
    const t0 = engine.now();
    listener = (fr, v, cents) => {
      if (fr.t - t0 > timeout) { listener = null; return resolve(null); }
      if (!ready) {
        if (!v) { quietSince ??= fr.t; if (fr.t - quietSince >= waitSilence) ready = true; }
        else quietSince = null;
        return;
      }
      if (!v) return;
      first ??= fr.t;
      if (fr.t - first > skip) vals.push({ f: fr.f, c: cents });
      if (vals.length * 0.006 >= need) {
        listener = null;
        resolve({ f: median(vals.map((x) => x.f)), c: median(vals.map((x) => x.c)) });
      }
    };
  });
}

async function startDetectSa() {
  if (!engine.running) return toast('Start the microphone first');
  $('detectStatus').textContent = 'Listening… sing Sa now and hold it.';
  const r = await captureHeld({ need: 2.5 });
  if (!r) return ($('detectStatus').textContent = "Didn't hear a steady note. Try again a little louder.");
  const n = freqToNote(r.f);
  settings.saNote = n.noteIdx;
  settings.saOct = Math.max(2, Math.min(4, n.octave));
  settings.saFine = n.cents;
  persist();
  $('saNote').value = settings.saNote;
  $('saOct').value = settings.saOct;
  $('saFine').value = settings.saFine;
  updateSa();
  $('detectStatus').textContent = `Detected ${r.f.toFixed(1)} Hz → Sa set to ${NOTE_NAMES[n.noteIdx]}${n.octave} ${fmtCents(n.cents)}.`;
}

async function measureRange() {
  if (!engine.running) return toast('Start the microphone first');
  const st = $('rangeStatus');
  $('measureRange').disabled = true;
  st.textContent = 'Step 1 of 2: sing your LOWEST comfortable note and hold it…';
  const lo = await captureHeld({ need: 1.8, skip: 0.3, timeout: 20 });
  if (!lo) { st.textContent = "Didn't hear a steady note. Try again."; $('measureRange').disabled = false; return; }
  const nl = nearestSwar(lo.c);
  st.textContent = `Lowest: ${label(nl.swar, nl.oct)}. Step 2 of 2: stop, then sing your HIGHEST comfortable note and hold it…`;
  const hi = await captureHeld({ need: 1.8, skip: 0.3, timeout: 20, waitSilence: 0.6 });
  $('measureRange').disabled = false;
  if (!hi) { st.textContent = "Didn't hear the high note. Try again."; return; }
  const nh = nearestSwar(hi.c);
  const a = { id: nl.swar.id, oct: nl.oct }, b = { id: nh.swar.id, oct: nh.oct };
  if (keyPos(a) >= keyPos(b)) { st.textContent = 'The high note came out lower than the low note. Try again.'; return; }
  settings.rangeLow = a;
  settings.rangeHigh = b;
  persist();
  ctx.onRangeChanged();
  st.textContent = `Range set: ${keyLabel(a)} → ${keyLabel(b)}. Use range stretch in Swarsthan to widen it gradually.`;
}

// ---------------- progress ----------------
function centsCell(m) {
  const cls = Math.abs(m) <= settings.tolerance * 0.4 ? 'okc' : m > 0 ? 'pos' : 'neg';
  return `<span class="${cls}">${fmtCents(m)}</span>`;
}

function renderProgress() {
  const rows = SWARS.filter((s) => stats[s.id]);
  $('statsTable').innerHTML = rows.length
    ? '<tr><th>Swar</th><th>Attempts</th><th>Accuracy</th><th>Tendency</th><th>Recent (last 12)</th></tr>' +
      rows
        .map((s) => {
          const st = stats[s.id];
          const acc = Math.round((st.hits / st.n) * 100);
          const tend = st.devN ? centsCell(st.sumDev / st.devN) : '–';
          const recent = st.recent.map((r) => (r.h ? '●' : '○')).join('');
          return `<tr><td class="sw">${s.id} <span class="muted">${s.short}</span></td><td>${st.n}</td><td>${acc}%</td><td>${tend}</td><td class="muted">${recent}</td></tr>`;
        })
        .join('')
    : '<tr><td class="muted">No data yet. Do a Swarsthan session first.</td></tr>';

  const h = loadHistory();
  $('historyTable').innerHTML = h.length
    ? '<tr><th>When</th><th>Exercise</th><th>Score</th><th>Strictness</th><th>Sa</th></tr>' +
      h
        .slice(0, 25)
        .map((e) => {
          const d = new Date(e.date);
          const pct = e.calls ? Math.round((e.hits / e.calls) * 100) : 0;
          return `<tr><td>${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td><td>${e.mode}</td><td>${e.hits}/${e.calls} (${pct}%)</td><td>±${e.tol}¢</td><td>${e.sa}</td></tr>`;
        })
        .join('')
    : '<tr><td class="muted">No sessions yet.</td></tr>';
}

$('resetProgress').onclick = () => {
  if (!confirm('Delete all your swar stats and session history? This cannot be undone.')) return;
  resetProgress();
  stats = loadStats();
  renderProgress();
};

// ---------------- keyboard ----------------
document.addEventListener('keydown', (e) => {
  if (e.target.matches('input, select')) return;
  riyaaz.handleKey(e);
});

// ---------------- misc ----------------
let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2600);
}

if ('serviceWorker' in navigator && location.protocol !== 'file:' && !TEST) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

initSettingsUI();
requestAnimationFrame(frame);
window.__app = { engine, ctx, riyaaz };
