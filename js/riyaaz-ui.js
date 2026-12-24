// Riyaaz tab: exercise picker, setups, run views, summaries, guided session.
import { Ladder } from './ladder.js';
import { SwarsthanDrill, steadinessLabel, sleep } from './drill.js';
import { SequenceRunner, tempoLabel, evennessLabel } from './sequence.js';
import { SWARS, SWAR_BY_ID, SHUDDHA_IDS, ALL_IDS, displayName, fmtCents, spokenName } from './swar.js';
import { swarPool, poolRange, keyLabel, mkNote, rangeOptions } from './range.js';
import { THAATS, ALANKARS, LAYAS, alankarNotes, degreeNote, permutations } from './patterns.js';
import { recordResult, recordRangeResult, loadRangeStats, clearRangeStat, addHistory } from './store.js';
import { speak } from './speech.js';

const $ = (id) => document.getElementById(id);
const avg = (a) => (a.length ? a.reduce((p, v) => p + v, 0) / a.length : null);
const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

const EX = {
  session: { title: 'Guided session', icon: '◎', desc: "A full riyaaz in timed blocks, one after another. Each block uses that exercise's own settings." },
  hold: { title: 'Long hold', icon: '━', desc: 'Hold Sa, or another swar, for several seconds. Shows how much you drift and wobble.' },
  swarsthan: { title: 'Swarsthan', icon: 'G', desc: "I call a random swar. You sing it from memory against the tanpura and hold it. I tell you whether it landed, and how close you were." },
  jumps: { title: 'Interval jumps', icon: '↕', desc: 'Sa → a swar → Sa, or a leap between any two swars. Builds swarsthan without leaning on Sa.' },
  meru: { title: 'Merukhand', icon: '⟲', desc: 'A small set of swars sung in different orders. Untimed: sing one swar after another at your own pace.' },
  alankar: { title: 'Alankar', icon: '♪', desc: 'Patterns at tempo, after a 4-beat count-in, in thah, dugun, tigun or chaugun. Each swar is judged, plus your tempo and evenness.' },
};
const ORDER = ['session', 'hold', 'swarsthan', 'jumps', 'meru', 'alankar'];

const opt = (v, t) => [v, t];
function selField(id, text, options, value) {
  return `<div class="field"><label for="${id}">${text}</label><select id="${id}">${options
    .map(([v, t]) => `<option value="${v}"${String(v) === String(value) ? ' selected' : ''}>${t}</option>`)
    .join('')}</select></div>`;
}
const checkField = (id, text, on) => `<label class="inline"><input type="checkbox" id="${id}"${on ? ' checked' : ''}> ${text}</label>`;
const thaatOptions = () => Object.keys(THAATS).map((k) => opt(k, `${k}  (${THAATS[k].join(' ')})`));
const speakNotes = (notes) => notes.map((n) => spokenName(n.swar, n.oct, 'short')).join(', ');

export function createRiyaaz(ctx) {
  const S = () => ctx.settings;
  const drillLadder = new Ladder($('drillCanvas'));
  const seqLadder = new Ladder($('seqCanvas'));
  let active = null; // {runner, view, ladder}
  let currentKind = 'swarsthan';
  let session = null; // {name, deadline, idx, total, stopped}
  let timed = null; // {T, item, cur}
  let wakeLock = null;

  // ---------------- views ----------------
  const VIEWS = ['rzPicker', 'rzSetup', 'drillRun', 'seqRun', 'interstitial', 'drillSummary'];
  function show(id) {
    VIEWS.forEach((v) => ($(v).hidden = v !== id));
    requestAnimationFrame(() => { drillLadder.resize(); seqLadder.resize(); });
  }

  function rangeText() {
    const s = S();
    return `${keyLabel(s.rangeLow)} → ${keyLabel(s.rangeHigh)}`;
  }

  function renderPicker() {
    $('rangeLine').textContent = rangeText();
    $('pickerGrid').innerHTML = ORDER.map(
      (k) => `<button class="pick${k === 'session' ? ' featured' : ''}" data-k="${k}"><span class="pick-icon">${EX[k].icon}</span><span class="pick-title">${EX[k].title}</span><span class="pick-desc">${EX[k].desc}</span></button>`
    ).join('');
    show('rzPicker');
  }
  $('pickerGrid').onclick = (e) => {
    const b = e.target.closest('.pick');
    if (b) openSetup(b.dataset.k);
  };
  $('rangeLink').onclick = (e) => {
    e.preventDefault();
    ctx.showTab('settings');
    $('rangeCard').scrollIntoView({ behavior: 'smooth' });
  };
  $('setupBack').onclick = renderPicker;
  $('backBtn').onclick = renderPicker;
  $('againBtn').onclick = () => start(currentKind);
  $('setupStart').onclick = () => start(currentKind);

  // ---------------- setups ----------------
  function openSetup(kind) {
    currentKind = kind;
    $('setupTitle').textContent = EX[kind].title;
    $('setupDesc').textContent = EX[kind].desc;
    SETUPS[kind]();
    $('setupStart').textContent = kind === 'session' ? 'Start session' : 'Start';
    show('rzSetup');
  }

  function bindAll(obj, map) {
    for (const [id, key, conv] of map) {
      const el = $(id);
      if (!el) continue;
      el.onchange = () => {
        const v = el.type === 'checkbox' ? el.checked : el.value;
        obj[key] = conv ? conv(v) : v;
        ctx.persist();
        if (el.dataset.rerender) SETUPS[currentKind]();
      };
    }
  }
  const tolField = () =>
    selField('fTol', 'Strictness', [opt(25, 'Beginner ±25¢'), opt(15, 'Intermediate ±15¢'), opt(8, 'Advanced ±8¢')], S().tolerance);
  const bindTol = () => bindAll(S(), [['fTol', 'tolerance', Number]]);
  const rangeNote = () => `<p class="hint">Uses your range: <b>${rangeText()}</b> (change it in Settings).</p>`;

  const SETUPS = {
    swarsthan() {
      const d = S().drill;
      $('setupBody').innerHTML = `
        <div class="field"><label>Swars</label>
          <div class="seg" id="presetSeg">
            <button data-v="shuddha">Shuddha (7)</button><button data-v="all">All 12</button><button data-v="custom">Custom</button>
          </div>
          <div class="swar-picks" id="customPicks"${d.preset === 'custom' ? '' : ' hidden'}>${SWARS.map((s) => `<button data-id="${s.id}" title="${s.full}">${s.id}</button>`).join('')}</div>
        </div>
        ${rangeNote()}
        ${checkField('fStretch', 'Range stretch: now and then, ask for one swar just beyond my range', d.stretch)}
        ${checkField('fStrict', 'Must be sung in the asked saptak', d.strictOctave)}
        <div class="grid2">
          ${selField('fCount', 'Calls', [10, 15, 20, 30, 40].map((n) => opt(n, n)), d.count)}
          ${selField('fHold', 'Hold each swar', [1.5, 2, 3, 4].map((n) => opt(n, n + ' s')), d.hold)}
          ${tolField()}
          ${selField('fRef', 'Play the correct swar', [opt('never', 'Never'), opt('wrong', 'When I miss'), opt('always', 'After every call')], d.reference)}
        </div>`;
      const seg = $('presetSeg');
      const paint = () => {
        seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === d.preset));
        $('customPicks').hidden = d.preset !== 'custom';
        $('customPicks').querySelectorAll('button').forEach((b) => b.classList.toggle('on', d.custom.includes(b.dataset.id)));
      };
      seg.onclick = (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        d.preset = b.dataset.v;
        ctx.persist();
        paint();
      };
      $('customPicks').onclick = (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        const id = b.dataset.id;
        d.custom = d.custom.includes(id) ? d.custom.filter((x) => x !== id) : [...d.custom, id];
        ctx.persist();
        paint();
      };
      paint();
      bindAll(d, [['fStretch', 'stretch'], ['fStrict', 'strictOctave'], ['fCount', 'count', Number], ['fHold', 'hold', Number], ['fRef', 'reference']]);
      bindTol();
    },
    hold() {
      const h = S().hold;
      $('setupBody').innerHTML = `<div class="grid2">
        ${selField('fWhich', 'Which swar', [opt('sa', 'Sa only'), opt('sapa', 'Sa and Pa'), opt('mine', 'Random from my Swarsthan swars')], h.which)}
        ${selField('fSecs', 'Hold for', [5, 8, 12, 20].map((n) => opt(n, n + ' s')), h.secs)}
        ${selField('fCount', 'Holds', [3, 4, 6, 10].map((n) => opt(n, n)), h.count)}
        ${tolField()}</div>`;
      bindAll(h, [['fWhich', 'which'], ['fSecs', 'secs', Number], ['fCount', 'count', Number]]);
      bindTol();
    },
    jumps() {
      const j = S().jumps;
      $('setupBody').innerHTML = `
        ${selField('fMode', 'Jump type', [opt('sa', 'Sa → swar → Sa'), opt('any', 'Between any two swars')], j.mode)}
        ${selField('fThaat', 'Swars from thaat', thaatOptions(), j.thaat)}
        ${rangeNote()}
        <div class="grid2">${selField('fCount', 'Jumps', [8, 12, 16, 24].map((n) => opt(n, n)), j.count)}${tolField()}</div>`;
      bindAll(j, [['fMode', 'mode'], ['fThaat', 'thaat'], ['fCount', 'count', Number]]);
      bindTol();
    },
    meru() {
      const m = S().meru;
      const size = +m.size;
      const scale = THAATS[m.thaat];
      const starts = [];
      for (let d = 0; d + size - 1 <= 7; d++) {
        const set = [...Array(size).keys()].map((k) => degreeNote(scale, d + k).label).join(' ');
        starts.push(opt(String(d), set));
      }
      starts.push(opt('random', 'Random set each time'));
      const startVal = m.start === 'random' || +m.start + size - 1 <= 7 ? m.start : '0';
      $('setupBody').innerHTML = `
        <div class="grid2">
          ${selField('fThaat', 'Thaat', thaatOptions(), m.thaat)}
          ${selField('fSize', 'Swars in the set', [opt(3, '3 swars (6 orders)'), opt(4, '4 swars (24 orders)')], m.size)}
        </div>
        ${selField('fStart', 'Set', starts, startVal)}
        <div class="grid2">
          ${selField('fOrder', 'Orders', [opt('random', 'Random orders'), opt('full', 'All orders, one by one (full merukhand)')], m.order)}
          ${selField('fCount', 'Rounds (random orders)', [6, 10, 15, 20].map((n) => opt(n, n)), m.count)}
          ${tolField()}
        </div>
        <p class="hint">Sing each swar clearly, one after another. Breaks between swars are fine. I match what you sang to the expected order, so one slip doesn't spoil the rest.</p>`;
      $('fThaat').dataset.rerender = 1;
      $('fSize').dataset.rerender = 1;
      bindAll(m, [['fThaat', 'thaat'], ['fSize', 'size', Number], ['fStart', 'start'], ['fOrder', 'order'], ['fCount', 'count', Number]]);
      bindTol();
    },
    alankar() {
      const a = S().alankar;
      $('setupBody').innerHTML = `
        ${selField('fPat', 'Pattern', ALANKARS.map((p) => opt(p.id, `${p.name}: ${p.hint}`)), a.pattern)}
        <div class="grid2">
          ${selField('fThaat', 'Thaat', thaatOptions(), a.thaat)}
          ${selField('fPart', 'Direction', [opt('both', 'Arohi + avrohi'), opt('arohi', 'Arohi only'), opt('avrohi', 'Avrohi only')], a.part)}
          ${selField('fLaya', 'Laya', [opt('thah', 'Thah (1 swar per beat)'), opt('dugun', 'Dugun (2 per beat)'), opt('tigun', 'Tigun (3 per beat)'), opt('chaugun', 'Chaugun (4 per beat)'), opt('ladder', 'Laya ladder: thah → dugun → chaugun')], a.laya)}
          <div class="field"><label for="fBpm">Tempo (BPM)</label><input type="number" id="fBpm" min="30" max="160" step="1" value="${a.bpm}"></div>
          ${selField('fReps', 'Repeat', [1, 2, 3].map((n) => opt(n, n + '×')), a.reps)}
          ${tolField()}
        </div>
        ${checkField('fClick', 'Click on every beat (the count-in always plays)', a.click)}
        <p class="hint">After the 4-beat count-in, sing one swar per slot. Follow the bars on the ladder: upcoming swars come in from the right. Judging allows for mic delay, so you won't be marked late because of the laptop.</p>`;
      bindAll(a, [['fPat', 'pattern'], ['fThaat', 'thaat'], ['fPart', 'part'], ['fLaya', 'laya'], ['fBpm', 'bpm', (v) => Math.max(30, Math.min(160, +v || 60))], ['fReps', 'reps', Number], ['fClick', 'click']]);
      bindTol();
    },
    session() {
      const blocks = S().session.blocks;
      const total = () => blocks.filter((b) => b.on).reduce((a, b) => a + b.min, 0);
      $('setupBody').innerHTML = `<div class="blocks">${blocks
        .map(
          (b, i) => `<div class="block-row"><label class="inline"><input type="checkbox" data-i="${i}" class="bOn"${b.on ? ' checked' : ''}> ${EX[b.type].title}</label>
          <select data-i="${i}" class="bMin">${[1, 2, 3, 4, 5, 6, 8, 10, 12, 15].map((n) => `<option value="${n}"${n === b.min ? ' selected' : ''}>${n} min</option>`).join('')}</select></div>`
        )
        .join('')}</div><p class="muted">Total: <b id="sessTotal">${total()} min</b></p>
        <p class="hint">Each block uses that exercise's own settings. Open an exercise from the list to change them. When a block's time runs out, its current exercise finishes before moving on.</p>`;
      $('setupBody').querySelectorAll('.bOn').forEach((el) => (el.onchange = () => { blocks[+el.dataset.i].on = el.checked; ctx.persist(); $('sessTotal').textContent = total() + ' min'; }));
      $('setupBody').querySelectorAll('.bMin').forEach((el) => (el.onchange = () => { blocks[+el.dataset.i].min = +el.value; ctx.persist(); $('sessTotal').textContent = total() + ' min'; }));
    },
  };

  // ---------------- run controls ----------------
  document.querySelectorAll('.pauseBtn').forEach((b) => (b.onclick = togglePause));
  document.querySelectorAll('.skipBtn').forEach((b) => (b.onclick = () => active?.runner.skip()));
  document.querySelectorAll('.stopBtn').forEach((b) => (b.onclick = stopAll));

  function togglePause() {
    if (!active) return;
    const r = active.runner;
    if (r.paused) r.resume();
    else r.pause();
    document.querySelectorAll('.pauseBtn').forEach((b) => (b.textContent = r.paused ? 'Resume' : 'Pause'));
    if (r.paused) {
      $('promptStatus').textContent = 'Paused';
      $('seqStatus').textContent = 'Paused';
      timed = null;
    }
  }

  function stopAll() {
    if (session) session.stopped = true;
    active?.runner.stop();
  }

  function setTop(view, progress, score) {
    const root = $(view);
    if (progress != null) root.querySelector('.run-progress').textContent = progress;
    if (score != null) root.querySelector('.run-score').textContent = score;
  }

  async function lockScreen() {
    try { wakeLock = await navigator.wakeLock?.request('screen'); } catch {}
  }
  function unlockScreen() {
    wakeLock?.release?.();
    wakeLock = null;
  }

  // ---------------- start ----------------
  async function start(kind) {
    if (!ctx.engine.running) return ctx.toast('Start the microphone first');
    currentKind = kind;
    document.querySelectorAll('.pauseBtn').forEach((b) => (b.textContent = 'Pause'));
    await lockScreen();
    if (kind === 'session') return runSession();
    const out = await runExercise(kind);
    unlockScreen();
    if (!out) return;
    if (!out.results.some((r) => !r.skipped && r.verdict !== 'skipped')) return openSetup(kind);
    const sum = summarize(out);
    addHistory({ date: new Date().toISOString(), mode: EX[kind].title, calls: sum.n, hits: sum.hits, tol: S().tolerance, sa: ctx.saLabel() });
    showSummary(EX[kind].title, sum);
  }

  function runExercise(kind, deadline = null) {
    return kind === 'swarsthan' || kind === 'hold' ? runDrill(kind, deadline) : runSeq(kind, deadline);
  }

  // ---------------- single-swar drills ----------------
  function runDrill(kind, deadline) {
    const s = S();
    let pool, opts;
    const drillIds = s.drill.preset === 'shuddha' ? SHUDDHA_IDS : s.drill.preset === 'all' ? ALL_IDS : s.drill.custom;
    if (kind === 'swarsthan') {
      pool = swarPool(drillIds, s, { stretch: s.drill.stretch });
      opts = { count: deadline ? Infinity : s.drill.count, hold: s.drill.hold, timeLimit: s.drill.timeLimit, reference: s.drill.reference, strictOctave: s.drill.strictOctave, adaptive: true };
    } else {
      const h = s.hold;
      pool = h.which === 'sa' ? [mkNote(SWAR_BY_ID.S, 0)] : h.which === 'sapa' ? [mkNote(SWAR_BY_ID.S, 0), mkNote(SWAR_BY_ID.P, 0)] : swarPool(drillIds, s);
      opts = { count: deadline ? Infinity : h.count, hold: h.secs, timeLimit: 8, reference: 'never', strictOctave: true, adaptive: false };
    }
    if (!pool.length) {
      ctx.toast('No swars fall inside your range for this setup');
      return Promise.resolve(null);
    }
    const [lo, hi] = poolRange(pool);
    Object.assign(drillLadder, { guide: null, nowFrac: 1, span: 6, tol: s.tolerance, target: null });
    drillLadder.setRange(lo, hi);
    drillLadder.clear();
    show('drillRun');
    setTop('drillRun', '', '');
    return new Promise((resolve) => {
      let hits = 0, judged = 0;
      const runner = new SwarsthanDrill({
        ctx, pool, opts, deadline,
        cb: {
          onPrompt(t) {
            drillLadder.unfreeze();
            drillLadder.target = t.pos;
            setTop('drillRun', deadline ? '' : `${t.n} / ${t.count}`);
            $('promptLabel').textContent = t.label;
            $('promptName').textContent = displayName(t.swar, t.oct) + (t.stretch ? ' · range stretch' : '');
            $('promptStatus').textContent = 'Listen…';
            $('promptCard').className = 'prompt' + (t.stretch ? ' stretch' : '');
            $('resultCard').hidden = true;
          },
          onListen() {
            $('promptStatus').textContent = kind === 'hold' ? `Sing and hold for ${opts.hold} s` : 'Sing now';
            $('promptCard').classList.add('listening');
          },
          onCapture() { $('promptStatus').textContent = 'Hearing you…'; },
          onLanded() {
            $('promptStatus').textContent = 'Landed. Keep holding…';
            $('promptCard').classList.remove('listening');
            $('promptCard').classList.add('landed');
          },
          onResult(r) {
            drillLadder.freeze(ctx.engine.now());
            $('promptCard').classList.remove('listening', 'landed');
            $('promptStatus').textContent = '';
            if (kind === 'swarsthan') {
              recordResult(ctx.stats, r);
              ctx.saveStats();
              if (r.stretch) recordRangeResult(r);
            }
            if (r.verdict !== 'skipped' && r.verdict !== 'silent') judged++;
            if (r.verdict === 'hit') hits++;
            setTop('drillRun', null, `${hits} hit${hits === 1 ? '' : 's'} of ${judged}`);
            showDrillResult(r, kind);
          },
          onDone(results, stopped) {
            active = null;
            resolve({ kind, results, stopped, pool });
          },
        },
      });
      active = { runner, view: 'drillRun', ladder: drillLadder };
      runner.run();
    });
  }

  function showDrillResult(r, kind) {
    const v = $('verdict'), det = $('verdictDetail'), needle = $('resultNeedle');
    $('resultCard').hidden = false;
    v.className = 'verdict ' + r.verdict;
    needle.classList.add('hidden-mark');
    const bits = [];
    if (r.verdict === 'hit' || r.verdict === 'off') {
      ctx.setNeedle(needle, r.dev);
      bits.push(r.settled ? `landed in ${r.landingTime.toFixed(1)} s` : `never settled within ±${r.tol}¢`);
      bits.push(steadinessLabel(r.sd));
      if (r.approach === 'below') bits.push('slid up from below');
      if (r.approach === 'above') bits.push('came down from above');
      if (kind === 'hold' && r.settled && Math.abs(r.drift) >= 8) bits.push(`drifted ${Math.abs(Math.round(r.drift))}¢ ${r.drift > 0 ? 'sharp' : 'flat'}`);
    }
    switch (r.verdict) {
      case 'hit': v.textContent = `✓ Sur laga: ${r.label}  ${fmtCents(r.dev)}`; break;
      case 'off': v.textContent = `Close: ${Math.abs(Math.round(r.dev))}¢ ${r.dev > 0 ? 'sharp' : 'flat'}`; break;
      case 'wrong': {
        const same = r.sung.swar.id === r.swar.id;
        v.textContent = same ? `✗ Right swar, wrong saptak (${r.sung.label})` : `✗ That was ${r.sung.label} (${r.sung.swar.full})`;
        bits.push(`${fmtCents(r.sung.dev)} from ${r.sung.label}`, `asked ${r.label}`);
        break;
      }
      case 'silent':
        v.textContent = "Didn't hear you";
        bits.push(r.stretch ? 'That one was a range stretch. Fine to skip if it is out of reach' : 'Check the mic level bar, or lower the sensitivity in Settings');
        break;
      case 'skipped': v.textContent = 'Skipped'; break;
    }
    det.textContent = bits.filter(Boolean).join(' · ');
  }

  // ---------------- sequence exercises ----------------
  const makers = {
    jumps(s) {
      const pool = swarPool(THAATS[s.jumps.thaat], s);
      const sa = mkNote(SWAR_BY_ID.S, 0);
      const others = pool.filter((p) => p.pos !== 0);
      if (others.length < 2) return null;
      let last = null;
      return {
        count: s.jumps.count,
        makeItem() {
          let notes;
          if (s.jumps.mode === 'sa') {
            let x;
            do x = pick(others); while (last != null && x.pos === last);
            last = x.pos;
            notes = [sa, x, sa];
          } else {
            let a, b;
            do { a = pick(pool); b = pick(pool); } while (a.pos === b.pos || (last && a.pos === last[0] && b.pos === last[1]));
            last = [a.pos, b.pos];
            notes = [a, b];
          }
          notes = notes.map((n) => ({ ...n }));
          return { title: 'Interval jump', notes, speak: speakNotes(notes) };
        },
      };
    },
    meru(s, inSession) {
      const m = s.meru;
      const scale = THAATS[m.thaat];
      const size = +m.size;
      const maxStart = 8 - size;
      const perms = permutations([...Array(size).keys()]);
      let setStart = m.start === 'random' ? randInt(0, maxStart) : Math.min(+m.start, maxStart);
      let lastKey = '';
      return {
        count: m.order === 'full' ? perms.length : m.count,
        makeItem(i) {
          if (m.start === 'random' && (m.order === 'random' || (i > 0 && i % perms.length === 0))) setStart = randInt(0, maxStart);
          const base = [...Array(size).keys()].map((k) => degreeNote(scale, setStart + k));
          let perm;
          if (m.order === 'full') perm = perms[i % perms.length];
          else {
            do perm = pick(perms); while (perm.join() === lastKey);
            lastKey = perm.join();
          }
          const notes = perm.map((k) => ({ ...base[k] }));
          const no = m.order === 'full' ? ` · ${(i % perms.length) + 1} of ${perms.length}` : '';
          return { title: `Merukhand · set ${base.map((b) => b.label).join(' ')}${no}`, notes, speak: speakNotes(notes) };
        },
      };
    },
    alankar(s, inSession) {
      const a = s.alankar;
      const scale = THAATS[a.thaat];
      const layas = a.laya === 'ladder' ? ['thah', 'dugun', 'chaugun'] : [a.laya];
      const patIdx = Math.max(0, ALANKARS.findIndex((x) => x.id === a.pattern));
      const per = layas.length * a.reps;
      return {
        count: per,
        makeItem(i) {
          const pat = ALANKARS[(patIdx + (inSession ? Math.floor(i / per) : 0)) % ALANKARS.length];
          const L = LAYAS[layas[i % layas.length]];
          const notes = alankarNotes(scale, pat.pat, a.part).map((n, k) => ({ ...n, start: k / L.npb, dur: 1 / L.npb }));
          return {
            title: `${pat.name} · ${L.name} · ${a.bpm} BPM`,
            notes,
            speak: `${pat.name}. ${L.name}.`,
            timed: { bpm: +a.bpm, click: a.click, countIn: 4 },
            laya: L.name,
          };
        },
      };
    },
  };

  function renderTiles(item) {
    let html = '', lastG = null, lastPart = null;
    item.notes.forEach((n, k) => {
      if (lastPart && n.part !== lastPart) html += '<span class="tile-break"></span>';
      const gs = n.group != null && lastG != null && n.group !== lastG;
      html += `<span class="tile${gs ? ' gs' : ''}" data-k="${k}">${n.label}<small></small></span>`;
      lastG = n.group;
      lastPart = n.part;
    });
    const el = $('seqTiles');
    el.innerHTML = html;
    el.classList.toggle('small', item.notes.length > 16);
    el.classList.toggle('tiny', item.notes.length > 40);
  }
  const tile = (k) => $('seqTiles').querySelector(`[data-k="${k}"]`);

  function runSeq(kind, deadline) {
    const s = S();
    const inSession = !!deadline;
    const mk = makers[kind](s, inSession);
    if (!mk) {
      ctx.toast('Not enough swars inside your range for this setup');
      return Promise.resolve(null);
    }
    Object.assign(seqLadder, { guide: null, nowFrac: 1, span: 6, tol: s.tolerance, target: null });
    seqLadder.clear();
    show('seqRun');
    setTop('seqRun', '', '');
    return new Promise((resolve) => {
      let hitN = 0, totN = 0;
      const runner = new SequenceRunner({
        ctx,
        makeItem: mk.makeItem,
        count: inSession ? Infinity : mk.count,
        deadline,
        cb: {
          onItem(item, i) {
            seqLadder.unfreeze();
            timed = null;
            const ps = item.notes.map((n) => n.pos);
            seqLadder.setRange(Math.min(...ps) - 200, Math.max(...ps) + 200);
            Object.assign(seqLadder, { guide: null, nowFrac: 1, span: 6, target: null });
            setTop('seqRun', inSession ? '' : `${i + 1} / ${mk.count}`);
            $('seqTitle').textContent = item.title;
            renderTiles(item);
            $('seqStatus').textContent = 'Listen…';
            $('seqCard').className = 'prompt seq';
            $('seqResult').hidden = true;
          },
          onListen() {
            $('seqStatus').textContent = 'Sing the swars in order';
            $('seqCard').classList.add('listening');
          },
          onTarget(pos) { seqLadder.target = pos; },
          onCapture() {},
          onLiveNote(k, dev) {
            const t = tile(k);
            if (t) t.classList.add('live', Math.abs(dev) <= s.tolerance ? 'hit' : 'off');
          },
          onTimedStart(T, item) {
            timed = { T, item, cur: -2 };
            seqLadder.guide = item.notes.map((n) => ({ t0: T.t0 + n.start * T.beat, t1: T.t0 + (n.start + n.dur) * T.beat, pos: n.pos }));
            seqLadder.nowFrac = 0.6;
            seqLadder.span = 3.5;
            $('seqCard').classList.add('listening');
          },
          onResult(res) {
            seqLadder.freeze(ctx.engine.now());
            timed = null;
            seqLadder.target = null;
            $('seqCard').classList.remove('listening');
            $('seqStatus').textContent = '';
            if (!res.skipped) { hitN += res.hits; totN += res.n; }
            setTop('seqRun', null, totN ? `${hitN}/${totN} swars clean` : '');
            showSeqResult(res);
          },
          onDone(results, stopped) {
            active = null;
            timed = null;
            Object.assign(seqLadder, { guide: null, nowFrac: 1, span: 6 });
            resolve({ kind, results, stopped });
          },
        },
      });
      active = { runner, view: 'seqRun', ladder: seqLadder };
      runner.run();
    });
  }

  function showSeqResult(res) {
    $('seqTiles').querySelectorAll('.tile').forEach((t) => t.classList.remove('live', 'hit', 'off', 'cur'));
    res.notes.forEach((r, k) => {
      const t = tile(k);
      if (!t) return;
      t.classList.add(r.status);
      const small = t.querySelector('small');
      small.textContent = r.status === 'wrong' ? r.sung.label : r.status === 'off' ? fmtCents(r.dev) : '';
    });
    const v = $('seqVerdict'), det = $('seqDetail');
    $('seqResult').hidden = false;
    if (res.skipped) { v.className = 'verdict skipped'; v.textContent = 'Skipped'; det.textContent = ''; return; }
    if (res.silent) { v.className = 'verdict silent'; v.textContent = "Didn't hear you"; det.textContent = 'Check the mic level bar, or lower the sensitivity in Settings'; return; }
    const ratio = res.hits / res.n;
    v.className = 'verdict ' + (ratio === 1 ? 'hit' : ratio >= 0.6 ? 'off' : 'wrong');
    v.textContent = ratio === 1 ? `✓ All ${res.n} swars clean` : `${res.hits} / ${res.n} swars clean`;
    const bits = [];
    const wrong = res.notes.filter((r) => r.status === 'wrong').slice(0, 3).map((r) => `${r.note.label} sung as ${r.sung.label}`);
    const off = res.notes.filter((r) => r.status === 'off').slice(0, 3).map((r) => `${r.note.label} ${fmtCents(r.dev)}`);
    const missed = res.notes.filter((r) => r.status === 'missed').length;
    bits.push(...wrong, ...off);
    if (missed) bits.push(`${missed} not heard`);
    if (res.timing) {
      bits.push(tempoLabel(res.timing.tempo));
      if (res.timing.evenness != null) bits.push(evennessLabel(res.timing.evenness));
    }
    det.textContent = bits.join(' · ');
  }

  // ---------------- guided session ----------------
  async function runSession() {
    const blocks = S().session.blocks.filter((b) => b.on && b.min > 0);
    if (!blocks.length) {
      unlockScreen();
      return ctx.toast('Turn on at least one block');
    }
    session = { stopped: false, total: blocks.length };
    const outs = [];
    for (let i = 0; i < blocks.length && !session.stopped; i++) {
      const b = blocks[i];
      show('interstitial');
      $('interTitle').textContent = EX[b.type].title;
      $('interSub').textContent = `Block ${i + 1} of ${blocks.length} · ${b.min} min`;
      if (S().speak) await speak(`Next: ${EX[b.type].title}. ${b.min} minute${b.min > 1 ? 's' : ''}.`);
      await sleep(1500);
      if (session.stopped) break;
      Object.assign(session, { name: EX[b.type].title, idx: i + 1, deadline: performance.now() + b.min * 60000 });
      const out = await runExercise(b.type, session.deadline);
      if (out) outs.push(out);
      if (out?.stopped) break;
    }
    session = null;
    unlockScreen();
    if (!outs.length) return renderPicker();
    let n = 0, hits = 0;
    const sums = outs.map((o) => {
      const s = summarize(o);
      n += s.n;
      hits += s.hits;
      return { o, s };
    });
    addHistory({ date: new Date().toISOString(), mode: 'Guided session', calls: n, hits, tol: S().tolerance, sa: ctx.saLabel() });
    const tips = sums.flatMap(({ o, s }) => s.tips.slice(0, 2).map((t) => `<b>${EX[o.kind].title}:</b> ${t}`));
    const table =
      '<table class="table"><tr><th>Block</th><th>Score</th></tr>' +
      sums.map(({ o, s }) => `<tr><td class="sw">${EX[o.kind].title}</td><td>${s.hits} / ${s.n}${s.n ? ` (${Math.round((s.hits / s.n) * 100)}%)` : ''}</td></tr>`).join('') +
      '</table>';
    showSummary('Riyaaz session complete', {
      n, hits, tips, table,
      suggestions: sums.flatMap(({ s }) => s.suggestions || []),
    });
  }

  // ---------------- summaries ----------------
  function summarize(out) {
    return out.kind === 'swarsthan' || out.kind === 'hold' ? summarizeDrill(out) : summarizeSeq(out);
  }

  function centsCell(m) {
    const cls = Math.abs(m) <= S().tolerance * 0.4 ? 'okc' : m > 0 ? 'pos' : 'neg';
    return `<span class="${cls}">${fmtCents(m)}</span>`;
  }

  function summarizeDrill(out) {
    const tol = S().tolerance;
    const judged = out.results.filter((r) => r.verdict !== 'skipped' && r.verdict !== 'silent');
    const hits = judged.filter((r) => r.verdict === 'hit').length;
    const by = new Map();
    for (const r of judged) {
      const e = by.get(r.label) || { label: r.label, pos: r.pos, swar: r.swar, n: 0, hits: 0, devs: [], wrong: [], sds: [], lands: [], drifts: [] };
      e.n++;
      if (r.verdict === 'hit') e.hits++;
      if (r.verdict === 'wrong') e.wrong.push(r.sung.label);
      else {
        e.devs.push(r.dev);
        e.sds.push(r.sd);
        if (r.settled) { e.lands.push(r.landingTime); e.drifts.push(r.drift); }
      }
      by.set(r.label, e);
    }
    const rows = [...by.values()].sort((a, b) => a.pos - b.pos);
    const tips = [];
    for (const e of rows) {
      const m = avg(e.devs);
      if (e.devs.length >= 2 && Math.abs(m) >= Math.max(8, tol * 0.5)) tips.push(`Your <b>${e.label}</b> (${e.swar.full}) tends to be <b>${m > 0 ? 'sharp' : 'flat'}</b> by about ${Math.abs(Math.round(m))}¢.`);
      if (e.wrong.length) tips.push(`<b>${e.label}</b> was mistaken for ${[...new Set(e.wrong)].join(', ')}.`);
    }
    const ok = judged.filter((r) => r.verdict !== 'wrong');
    if (ok.length >= 4 && ok.filter((r) => r.approach === 'below').length / ok.length >= 0.3) tips.push('You often <b>slide up into the swar from below</b>. Try to start right on the note.');
    const la = avg(ok.filter((r) => r.settled).map((r) => r.landingTime));
    if (la != null && la > 0.6) tips.push(`It takes you about ${la.toFixed(1)} s to settle. Aim for under 0.4 s: hear the swar in your head before you sing.`);
    const sdAvg = avg(ok.map((r) => r.sd));
    if (sdAvg != null && sdAvg > 15) tips.push('Your held notes waver. Practise long, steady holds with good breath support.');
    if (out.kind === 'hold') {
      const dr = avg(ok.filter((r) => r.settled).map((r) => r.drift));
      if (dr != null && Math.abs(dr) >= 8) tips.push(`During long holds you drift <b>${dr > 0 ? 'sharp' : 'flat'}</b> by about ${Math.abs(Math.round(dr))}¢. Listen to the tanpura throughout, not only at the start.`);
    }
    if (!tips.length && judged.length) tips.push('Clean work. Consider raising the strictness or widening your range.');

    const isHold = out.kind === 'hold';
    const table =
      `<table class="table"><tr><th>Swar</th><th>Hits</th><th>Avg offset</th><th>Steadiness</th><th>${isHold ? 'Drift' : 'Landing'}</th></tr>` +
      rows
        .map((e) => {
          const m = avg(e.devs), sd = avg(e.sds), la2 = avg(e.lands), dr = avg(e.drifts);
          const last = isHold ? (dr == null ? '–' : fmtCents(dr)) : la2 == null ? '–' : la2.toFixed(1) + ' s';
          return `<tr><td class="sw">${e.label}</td><td>${e.hits}/${e.n}</td><td>${m == null ? '–' : centsCell(m)}</td><td>${sd == null ? '–' : steadinessLabel(sd)}</td><td>${last}</td></tr>`;
        })
        .join('') +
      '</table>';

    // range-stretch suggestions
    const suggestions = [];
    if (out.kind === 'swarsthan') {
      const rs = loadRangeStats();
      const seen = new Set();
      for (const r of out.results) {
        if (!r.stretch || seen.has(r.label)) continue;
        seen.add(r.label);
        const a = rs[r.label] || [];
        const last4 = a.slice(-4);
        if (last4.length >= 4 && last4.reduce((p, v) => p + v, 0) >= 3) suggestions.push({ label: r.label, side: r.stretch, key: { id: r.swar.id, oct: r.oct } });
      }
    }
    return { n: judged.length, hits, tips, table, suggestions };
  }

  function summarizeSeq(out) {
    const tol = S().tolerance;
    const items = out.results.filter((r) => !r.skipped);
    const notes = items.flatMap((r) => r.notes);
    const hits = notes.filter((r) => r.status === 'hit').length;
    const by = new Map();
    for (const r of notes) {
      const k = r.note.label;
      const e = by.get(k) || { label: k, pos: r.note.pos, swar: r.note.swar, n: 0, hits: 0, devs: [], wrong: [], missed: 0 };
      e.n++;
      if (r.status === 'hit') e.hits++;
      if (r.status === 'wrong') e.wrong.push(r.sung.label);
      else if (r.status === 'missed') e.missed++;
      else e.devs.push(r.dev);
      by.set(k, e);
    }
    const rows = [...by.values()].sort((a, b) => a.pos - b.pos);
    const tips = [];
    for (const e of rows) {
      const m = avg(e.devs);
      if (e.devs.length >= 3 && Math.abs(m) >= Math.max(8, tol * 0.5)) tips.push(`<b>${e.label}</b> tends to be <b>${m > 0 ? 'sharp' : 'flat'}</b> by about ${Math.abs(Math.round(m))}¢ inside phrases.`);
      if (e.wrong.length >= 2) tips.push(`<b>${e.label}</b> was sung as ${[...new Set(e.wrong)].join(', ')} ${e.wrong.length} times.`);
    }
    let table = '';
    if (out.kind === 'alankar') {
      const timed = items.filter((r) => r.timing && !r.silent);
      const byLaya = new Map();
      for (const r of timed) {
        const e = byLaya.get(r.item.laya) || { tempo: [], even: [] };
        e.tempo.push(r.timing.tempo);
        if (r.timing.evenness != null) e.even.push(r.timing.evenness);
        byLaya.set(r.item.laya, e);
      }
      for (const [laya, e] of byLaya) {
        const t = avg(e.tempo);
        if (Math.abs(t - 1) > 0.02) tips.push(`In <b>${laya}</b> you were ${tempoLabel(t)}.`);
        const ev = avg(e.even);
        if (ev != null && ev >= 0.12) tips.push(`In <b>${laya}</b> your swars were ${evennessLabel(ev)} in timing. Keep every swar the same length.`);
      }
      table =
        '<table class="table"><tr><th>Alankar</th><th>Clean</th><th>Tempo</th><th>Evenness</th></tr>' +
        items
          .map((r) => `<tr><td class="sw">${r.item.title}</td><td>${r.hits}/${r.n}</td><td>${r.timing ? tempoLabel(r.timing.tempo) : '–'}</td><td>${r.timing?.evenness != null ? evennessLabel(r.timing.evenness) : '–'}</td></tr>`)
          .join('') +
        '</table>';
    } else {
      table =
        '<table class="table"><tr><th>Swar</th><th>Clean</th><th>Avg offset</th><th>Wrong / missed</th></tr>' +
        rows.map((e) => { const m = avg(e.devs); return `<tr><td class="sw">${e.label}</td><td>${e.hits}/${e.n}</td><td>${m == null ? '–' : centsCell(m)}</td><td>${e.wrong.length} / ${e.missed}</td></tr>`; }).join('') +
        '</table>';
    }
    if (!tips.length && notes.length) tips.push(hits === notes.length ? 'Clean work. Next time make it harder: a stricter setting, a faster laya or a bigger set.' : 'No repeating problem stood out. Look at the red and amber swars above, and repeat those rounds slowly.');
    return { n: notes.length, hits, tips, table, suggestions: [] };
  }

  function showSummary(title, sum) {
    show('drillSummary');
    $('sumTitle').textContent = title;
    $('sumScore').textContent = sum.n ? `${sum.hits} / ${sum.n} · ${Math.round((sum.hits / sum.n) * 100)}%` : '–';
    $('sumTips').innerHTML = sum.tips.map((t) => `<p>${t}</p>`).join('');
    $('sumBody').innerHTML = sum.table;
    const sg = $('sumSuggest');
    sg.innerHTML = (sum.suggestions || [])
      .map((x, i) => `<div class="suggest"><span>🎯 You landed <b>${x.label}</b> cleanly 3 of the last 4 times. Ready to extend your ${x.side === 'low' ? 'lower' : 'upper'} range to ${x.label}?</span><button class="primary" data-i="${i}">Extend to ${x.label}</button></div>`)
      .join('');
    sg.querySelectorAll('button').forEach((b) => {
      b.onclick = () => {
        const x = sum.suggestions[+b.dataset.i];
        if (x.side === 'low') S().rangeLow = x.key;
        else S().rangeHigh = x.key;
        ctx.persist();
        clearRangeStat(x.label);
        ctx.onRangeChanged();
        b.closest('.suggest').innerHTML = `<span>✓ Range is now <b>${rangeText()}</b></span>`;
      };
    });
  }

  // ---------------- per-frame ----------------
  function feed(fr, cents) {
    if (!active) return;
    active.ladder.push(fr.t, cents);
    active.runner.feed(fr, cents);
  }

  function frame(now) {
    if (active) active.ladder.draw(now);
    if (session && session.deadline && active) {
      const left = Math.max(0, session.deadline - performance.now());
      const mm = Math.floor(left / 60000), ss = Math.floor((left % 60000) / 1000);
      const txt = left > 0 ? `${mm}:${String(ss).padStart(2, '0')} left` : 'finishing this one';
      document.querySelectorAll('.block-line').forEach((el) => (el.textContent = `Block ${session.idx}/${session.total} · ${session.name} · ${txt}`));
    } else document.querySelectorAll('.block-line').forEach((el) => (el.textContent = ''));
    if (timed) {
      const { T, item } = timed;
      let cur;
      if (now < T.t0) {
        const b = Math.ceil((T.t0 - now) / T.beat);
        $('seqStatus').textContent = `Count-in … ${b}`;
        cur = -1;
      } else {
        const beatPos = (now - T.t0) / T.beat;
        cur = item.notes.findIndex((n) => beatPos >= n.start && beatPos < n.start + n.dur);
        $('seqStatus').textContent = cur >= 0 ? 'Sing' : 'Judging…';
      }
      if (cur !== timed.cur) {
        if (timed.cur >= 0) tile(timed.cur)?.classList.remove('cur');
        if (cur >= 0) tile(cur)?.classList.add('cur');
        timed.cur = cur;
      }
    }
  }

  function handleKey(e) {
    if (!active) return false;
    if (e.code === 'Space') { e.preventDefault(); togglePause(); return true; }
    if (e.key === 's' || e.key === 'S') { active.runner.skip(); return true; }
    if (e.key === 'Escape') { stopAll(); return true; }
    return false;
  }

  renderPicker();
  return {
    feed, frame, handleKey,
    refresh() { if (!$('rzPicker').hidden) renderPicker(); },
    get active() { return active; },
    start, openSetup,
  };
}
