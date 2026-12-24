// Multi-swar exercises (interval jumps, merukhand, alankars).
//
// Untimed items: you sing the notes at your own pace. Afterwards the pitch track
// is cut into stable segments, which are aligned to the expected notes (edit
// distance), so an extra or missing note doesn't throw off the rest.
//
// Timed items: a count-in, then one note per slot at the chosen laya. The app
// finds the time offset and tempo that best fit your singing to the grid. That
// cancels out mic latency. Each note is judged from the middle of its slot, so
// repeated notes (S S R R) work too. Tempo drift and evenness come from the fit.

import { nearestSwar, label } from './swar.js';
import { speak, stopSpeaking } from './speech.js';
import { sleep, median, trimmedStd } from './drill.js';

// ---------- analysis helpers ----------

export function segment(frames, minDur = 0.12) {
  const segs = [];
  let cur = null;
  let pending = [];
  const close = () => {
    if (!cur) return;
    const dur = cur.t1 - cur.t0;
    if (dur >= minDur) segs.push({ t0: cur.t0, t1: cur.t1, dur, c: median(cur.cs), sd: trimmedStd(cur.cs) });
    cur = null;
  };
  const start = (f) => (cur = { t0: f.t, t1: f.t, cs: [f.c], ref: f.c });
  const add = (f) => {
    cur.cs.push(f.c);
    cur.t1 = f.t;
    cur.ref = median(cur.cs.slice(-12));
  };
  for (const f of frames) {
    if (f.c == null) continue;
    if (!cur) { start(f); continue; }
    if (f.t - cur.t1 > 0.08) { close(); pending = []; start(f); continue; }
    if (Math.abs(f.c - cur.ref) <= 45) {
      for (const p of pending) if (Math.abs(p.c - cur.ref) <= 45) add(p);
      pending = [];
      add(f);
    } else {
      pending.push(f);
      if (pending.length >= 3) {
        close();
        start(pending[0]);
        for (const p of pending.slice(1)) add(p);
        pending = [];
      }
    }
  }
  close();
  // merge neighbours on the same pitch separated by a short gap
  const merged = [];
  for (const s of segs) {
    const p = merged[merged.length - 1];
    if (p && s.t0 - p.t1 < 0.15 && Math.abs(s.c - p.c) < 30) {
      const w = p.dur + s.dur;
      p.c = (p.c * p.dur + s.c * s.dur) / w;
      p.sd = Math.max(p.sd, s.sd);
      p.t1 = s.t1;
      p.dur = p.t1 - p.t0;
    } else merged.push({ ...s });
  }
  return merged;
}

export function alignNotes(notes, segs) {
  const n = notes.length, m = segs.length;
  const DEL = 1.3;
  const ins = (s) => (s.dur < 0.3 ? 0.4 : 1.0);
  const sub = (i, j) => Math.min(3, Math.abs(segs[j].c - notes[i].pos) / 100);
  const D = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  const P = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1));
  for (let i = 1; i <= n; i++) { D[i][0] = i * DEL; P[i][0] = 1; }
  for (let j = 1; j <= m; j++) { D[0][j] = D[0][j - 1] + ins(segs[j - 1]); P[0][j] = 2; }
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const a = D[i - 1][j - 1] + sub(i - 1, j - 1);
      const b = D[i - 1][j] + DEL;
      const c = D[i][j - 1] + ins(segs[j - 1]);
      if (a <= b && a <= c) { D[i][j] = a; P[i][j] = 0; }
      else if (b <= c) { D[i][j] = b; P[i][j] = 1; }
      else { D[i][j] = c; P[i][j] = 2; }
    }
  }
  const match = new Array(n).fill(-1);
  let i = n, j = m;
  while (i > 0 || j > 0) {
    const p = P[i][j];
    if (i > 0 && j > 0 && p === 0) { match[i - 1] = j - 1; i--; j--; }
    else if (i > 0 && (j === 0 || p === 1)) i--;
    else j--;
  }
  return match;
}

function classify(note, dev, tol) {
  const near = nearestSwar(note.pos + dev);
  const same = near.swar.id === note.swar.id && near.oct === note.oct;
  const status = !same ? 'wrong' : Math.abs(dev) <= tol ? 'hit' : 'off';
  return { status, sung: { label: label(near.swar, near.oct), swar: near.swar, dev: near.dev } };
}

export function gridFit(frames, notes, T) {
  const F = frames;
  const ts = F.map((f) => f.t);
  const at = (t) => {
    let lo = 0, hi = F.length - 1;
    if (hi < 0) return null;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ts[mid] < t) lo = mid + 1;
      else hi = mid;
    }
    let j = lo;
    if (j > 0 && Math.abs(ts[j - 1] - t) < Math.abs(ts[j] - t)) j--;
    return Math.abs(ts[j] - t) < 0.02 ? F[j].c : null;
  };
  const Q = [0.35, 0.5, 0.65, 0.8];
  let best = { cost: Infinity, a: 0.1, b: 1 };
  for (let bi = -8; bi <= 8; bi++) {
    const b = 1 + bi * 0.01;
    for (let ai = -20; ai <= 60; ai++) {
      const a = ai * 0.01;
      let s = 0.02 * notes.length * (Math.abs(b - 1) * 10 + Math.abs(a - 0.12));
      for (const n of notes) {
        const st = T.t0 + a + b * n.start * T.beat;
        const d = b * n.dur * T.beat;
        for (const q of Q) {
          const c = at(st + q * d);
          s += c == null ? 1.2 : Math.min(3, Math.abs(c - n.pos) / 100);
        }
        if (s >= best.cost) break;
      }
      if (s < best.cost) best = { cost: s, a, b };
    }
  }
  return best;
}

// Least-squares line through (expected time, sung onset) pairs.
// slope = tempo ratio (>1 slower), residual spread = unevenness.
function lineFit(xs, ys) {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0, den = 0;
  for (let i = 0; i < n; i++) { num += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) ** 2; }
  const slope = den ? num / den : 1;
  const icpt = my - slope * mx;
  const res = xs.map((x, i) => ys[i] - (icpt + slope * x));
  return { slope, sd: Math.sqrt(res.reduce((a, r) => a + r * r, 0) / n) };
}

// ---------- runner ----------

export class SequenceRunner {
  // makeItem(i) -> {title, notes:[{swar,oct,pos,label,start?,dur?,group?,part?}], speak, timed?: {bpm, click, countIn}}
  constructor({ ctx, makeItem, count, deadline = null, cb }) {
    this.ctx = ctx;
    this.engine = ctx.engine;
    this.makeItem = makeItem;
    this.count = count;
    this.deadline = deadline;
    this.cb = cb;
    this.tol = ctx.settings.tolerance;
    this.results = [];
    this.state = 'idle';
    this.paused = false;
    this.stopped = false;
    this.lastVoicedAny = -1;
  }

  timeLeft() {
    return this.deadline == null || performance.now() < this.deadline;
  }

  async run() {
    let i = 0;
    let retry = null;
    while (i < this.count && !this.stopped && (retry || this.timeLeft())) {
      if (this.paused) {
        await sleep(150);
        continue;
      }
      const item = retry || this.makeItem(i);
      retry = null;
      this.item = item;
      this.state = 'prompt';
      this.cb.onItem(item, i);
      await this.waitForSilence(0.35, 3000);
      if (this.stopped) break;
      if (this.ctx.settings.speak && item.speak) await speak(item.speak);
      await sleep(200);
      if (this.stopped) break;
      if (this.paused) { retry = item; continue; }
      const res = item.timed ? await this.runTimed(item) : await this.runFree(item);
      if (this.stopped) break;
      if (!res) { retry = item; continue; }
      this.results.push(res);
      this.cb.onResult(res);
      await sleep(res.silent ? 1500 : 2600);
      i++;
    }
    this.state = 'done';
    stopSpeaking();
    this.cb.onDone(this.results, this.stopped);
  }

  waitForSilence(sec, maxMs) {
    const start = performance.now();
    return new Promise((res) => {
      const tick = () => {
        if (this.stopped || this.engine.now() - this.lastVoicedAny >= sec || performance.now() - start > maxMs) return res();
        setTimeout(tick, 60);
      };
      tick();
    });
  }

  runFree(item) {
    this.state = 'listen';
    this.L = { start: this.engine.now(), frames: [], onset: null, vrun: 0, first: null, lastVoiced: null, k: 0, run: null };
    this.cb.onListen?.(item);
    this.cb.onTarget?.(item.notes[0].pos);
    return new Promise((res) => (this._resolve = res));
  }

  runTimed(item) {
    const { bpm, click, countIn = 4 } = item.timed;
    const beat = 60 / bpm;
    const last = item.notes[item.notes.length - 1];
    const totalBeats = last.start + last.dur;
    const t0 = this.engine.now() + 0.4 + countIn * beat;
    const clicks = [];
    for (let b = -countIn; b < Math.ceil(totalBeats); b++) {
      if (b >= 0 && !click) break;
      clicks.push({ t: t0 + b * beat, accent: b < 0 ? b === -countIn : b % 4 === 0, soft: b >= 0 });
    }
    this.cancelClicks = this.engine.scheduleClicks(clicks);
    this.T = { t0, beat, countIn, from: t0 - 0.3, end: t0 + totalBeats * beat * 1.1 + 0.8, frames: [] }; // room for dragging + mic delay
    this.state = 'timed';
    this.cb.onTimedStart?.(this.T, item);
    return new Promise((res) => {
      this._resolve = res;
      this._safety = setTimeout(() => this.finish(this.evalTimed()), (this.T.end - this.engine.now() + 1.5) * 1000);
    });
  }

  feed(fr, cents) {
    const v = this.ctx.isVoiced(fr);
    if (v) this.lastVoicedAny = fr.t;
    const st = this.state;
    if (st !== 'listen' && st !== 'capture' && st !== 'timed') return;
    if (this.paused) return this.finish(null);
    const t = fr.t;

    if (st === 'timed') {
      if (t >= this.T.from) this.T.frames.push({ t, c: v ? cents : null });
      if (t >= this.T.end) this.finish(this.evalTimed());
      return;
    }

    const L = this.L;
    if (t < L.start) return;
    const notes = this.item.notes;
    if (st === 'listen') {
      if (v) {
        if (L.vrun === 0) L.first = t;
        if (++L.vrun >= 3) {
          L.onset = L.first;
          L.lastVoiced = t;
          this.state = 'capture';
          this.cb.onCapture?.();
        }
      } else L.vrun = 0;
      if (this.state === 'listen') {
        if (t - L.start > 9) this.finish(this.evalFree());
        return;
      }
    }

    if (v) {
      L.frames.push({ t, c: cents });
      L.lastVoiced = t;
      // live follower (display only; final judgement is done by alignment)
      if (!L.run || Math.abs(cents - L.run.ref) > 45 || t - L.run.last > 0.08) {
        L.run = { ref: cents, start: t, last: t, cs: [cents], counted: false };
      } else {
        L.run.cs.push(cents);
        L.run.last = t;
        L.run.ref = median(L.run.cs.slice(-9));
      }
      if (!L.run.counted && L.run.last - L.run.start >= 0.15 && L.k < notes.length) {
        const dev = L.run.ref - notes[L.k].pos;
        if (Math.abs(dev) <= 60) {
          L.run.counted = true;
          this.cb.onLiveNote?.(L.k, dev);
          L.k++;
          if (L.k < notes.length) this.cb.onTarget?.(notes[L.k].pos);
        }
      }
    } else {
      const sil = t - L.lastVoiced;
      if ((L.k >= notes.length && sil >= 0.5) || sil >= 2.0) return this.finish(this.evalFree());
    }
    if (t - L.onset > notes.length * 3 + 4) this.finish(this.evalFree());
  }

  evalFree() {
    const L = this.L;
    const item = this.item;
    const notes = item.notes;
    if (L.onset == null || L.frames.length < 8) return this.silentResult();
    const segs = segment(L.frames, 0.12);
    const match = alignNotes(notes, segs);
    const res = notes.map((note, i) => {
      const j = match[i];
      if (j < 0) return { note, status: 'missed' };
      const s = segs[j];
      const dev = s.c - note.pos;
      return { note, dev, sd: s.sd, ...classify(note, dev, this.tol) };
    });
    return this.pack(res, null);
  }

  evalTimed() {
    const T = this.T;
    const notes = this.item.notes;
    const F = T.frames;
    if (F.filter((f) => f.c != null).length < 10) return this.silentResult();
    const fit = gridFit(F, notes, T);
    const V = F.filter((f) => f.c != null);
    const onX = [], onY = [];
    const res = notes.map((note, k) => {
      const st = T.t0 + fit.a + fit.b * note.start * T.beat;
      const d = fit.b * note.dur * T.beat;
      const w = V.filter((f) => f.t >= st + 0.25 * d && f.t <= st + 0.85 * d).map((f) => f.c - note.pos);
      if (w.length < 3) return { note, status: 'missed' };
      const dev = median(w);
      const r = { note, dev, sd: trimmedStd(w), ...classify(note, dev, this.tol) };
      // onset timing, only where the swar changes
      if (k > 0 && notes[k - 1].pos !== note.pos) {
        const lim = Math.max(50, this.tol * 2);
        const cand = V.filter((f) => f.t >= st - 0.5 * d && f.t <= st + 0.6 * d);
        for (let i = 0; i + 2 < cand.length; i++) {
          if ([0, 1, 2].every((q) => Math.abs(cand[i + q].c - note.pos) <= lim)) {
            onX.push(T.t0 + note.start * T.beat);
            onY.push(cand[i].t);
            break;
          }
        }
      }
      return r;
    });
    let evenness = null, tempo = fit.b;
    if (onX.length >= 4) {
      const lf = lineFit(onX, onY);
      tempo = lf.slope;
      const noteSec = median(notes.map((n) => n.dur)) * T.beat * tempo;
      evenness = lf.sd / noteSec;
    }
    return this.pack(res, { tempo, evenness, bpm: this.item.timed.bpm });
  }

  silentResult() {
    return { item: this.item, silent: true, notes: this.item.notes.map((note) => ({ note, status: 'missed' })), hits: 0, n: this.item.notes.length, timing: null };
  }

  pack(notes, timing) {
    const hits = notes.filter((r) => r.status === 'hit').length;
    return { item: this.item, notes, hits, n: notes.length, timing, silent: false };
  }

  finish(result) {
    if (!this._resolve) return;
    clearTimeout(this._safety);
    this.cancelClicks?.();
    this.cancelClicks = null;
    this.state = 'judged';
    const r = this._resolve;
    this._resolve = null;
    r(result);
  }

  skip() {
    if (['listen', 'capture', 'timed'].includes(this.state)) {
      const res = this.silentResult();
      res.skipped = true;
      this.finish(res);
    }
  }

  pause() {
    this.paused = true;
    stopSpeaking();
  }

  resume() {
    this.paused = false;
  }

  stop() {
    this.stopped = true;
    stopSpeaking();
    this.finish(null);
  }
}

export function tempoLabel(b) {
  const pct = Math.round((b - 1) * 100);
  if (Math.abs(pct) <= 2) return 'tempo steady';
  return pct > 0 ? `dragging ${pct}% slow` : `rushing ${-pct}% fast`;
}

export function evennessLabel(e) {
  if (e == null) return '';
  if (e < 0.12) return 'even';
  if (e < 0.22) return 'slightly uneven';
  return 'uneven';
}
