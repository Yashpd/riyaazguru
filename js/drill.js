// Single-swar drills: Swarsthan (random calls) and Long hold.
// The app calls a swar, listens, and judges the landing.
import { nearestSwar, label, spokenName, centsToFreq } from './swar.js';
import { speak, stopSpeaking } from './speech.js';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const median = (a) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
export function trimmedStd(a) {
  if (a.length < 3) return 0;
  const s = [...a].sort((x, y) => x - y);
  const k = Math.floor(s.length * 0.1);
  const t = s.slice(k, s.length - k);
  const mean = t.reduce((p, v) => p + v, 0) / t.length;
  return Math.sqrt(t.reduce((p, v) => p + (v - mean) ** 2, 0) / t.length);
}
function slope(ts, ys) {
  const n = ts.length;
  if (n < 3) return 0;
  const mt = ts.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0, den = 0;
  for (let i = 0; i < n; i++) {
    num += (ts[i] - mt) * (ys[i] - my);
    den += (ts[i] - mt) ** 2;
  }
  return den ? num / den : 0;
}

const LAND_RUN = 0.25; // s within tolerance to count as "landed"

export class SwarsthanDrill {
  // pool: [{swar, oct, pos, label, stretch?}]
  // opts: {count, hold, timeLimit, reference, strictOctave, adaptive}
  constructor({ ctx, pool, opts, deadline = null, cb }) {
    this.ctx = ctx;
    this.engine = ctx.engine;
    this.o = opts;
    this.tol = ctx.settings.tolerance;
    this.saHz = ctx.saHz();
    this.pool = pool;
    this.deadline = deadline;
    this.cb = cb;
    this.results = [];
    this.state = 'idle';
    this.paused = false;
    this.stopped = false;
    this.last = null;
    this.lastVoicedAny = -1;
  }

  pick() {
    const normal = this.pool.filter((p) => !p.stretch);
    const stretch = this.pool.filter((p) => p.stretch);
    if (stretch.length && !this.last?.stretch && Math.random() < 0.14) {
      return stretch[Math.floor(Math.random() * stretch.length)];
    }
    const list = normal.length ? normal : this.pool;
    const stats = this.ctx.stats;
    const weights = list.map((p) => {
      let w = 1;
      if (this.o.adaptive) {
        const st = stats[p.swar.id];
        if (!st || st.recent.length < 3) w = 2;
        else {
          const hr = st.recent.reduce((a, r) => a + r.h, 0) / st.recent.length;
          const ds = st.recent.filter((r) => r.d != null).map((r) => Math.abs(r.d));
          const ad = ds.length ? ds.reduce((a, v) => a + v, 0) / ds.length : this.tol;
          w = 0.6 + 2.5 * (1 - hr) + Math.min(1.5, (ad / this.tol) * 0.6);
        }
      }
      if (this.last && list.length > 1) {
        if (this.last.swar.id === p.swar.id && this.last.oct === p.oct) w *= 0.08;
        else if (this.last.swar.id === p.swar.id) w *= 0.4;
      }
      return w;
    });
    const total = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * total;
    for (let i = 0; i < list.length; i++) {
      r -= weights[i];
      if (r <= 0) return list[i];
    }
    return list[list.length - 1];
  }

  timeLeft() {
    return this.deadline == null || performance.now() < this.deadline;
  }

  async run() {
    const count = this.o.count;
    let i = 0;
    let retry = null;
    while (i < count && !this.stopped && (retry || this.timeLeft())) {
      if (this.paused) {
        await sleep(150);
        continue;
      }
      const item = retry || this.pick();
      retry = null;
      this.last = item;
      const trial = { ...item, n: i + 1, count };
      this.trial = trial;
      this.state = 'prompt';
      this.cb.onPrompt(trial);
      await this.waitForSilence(0.35, 3000);
      if (this.stopped) break;
      const s = this.ctx.settings;
      if (s.speak) await speak(spokenName(item.swar, item.oct, s.nameStyle));
      await sleep(220);
      if (this.stopped) break;
      if (this.paused) {
        retry = item;
        continue;
      }
      const result = await this.listen();
      if (this.stopped) break;
      if (!result) {
        retry = item;
        continue;
      }
      this.results.push(result);
      this.cb.onResult(result);
      const ref = this.o.reference;
      const playRef = ref === 'always' || (ref === 'wrong' && result.verdict !== 'hit' && result.verdict !== 'skipped');
      if (playRef && result.verdict !== 'silent') {
        await sleep(500);
        this.state = 'reference';
        await this.engine.playTone(centsToFreq(this.saHz, trial.pos), 1.3);
        await sleep(250);
      } else {
        await sleep(result.verdict === 'hit' ? 1100 : 1600);
      }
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
        const now = this.engine.now();
        if (this.stopped || now - this.lastVoicedAny >= sec || performance.now() - start > maxMs) return res();
        setTimeout(tick, 60);
      };
      tick();
    });
  }

  listen() {
    this.state = 'listen';
    this.L = {
      start: this.engine.now(),
      frames: [],
      onset: null,
      voicedRun: 0,
      firstVoicedOfRun: null,
      lastVoiced: null,
      runStart: null,
      lastInTol: null,
      landed: null,
    };
    this.cb.onListen?.(this.trial);
    return new Promise((resolve) => {
      this._resolve = resolve;
    });
  }

  devOf(cents) {
    const d = cents - this.trial.pos;
    if (this.o.strictOctave) return d;
    return d - 1200 * Math.round(d / 1200);
  }

  feed(fr, cents) {
    const voiced = this.ctx.isVoiced(fr);
    if (voiced) this.lastVoicedAny = fr.t;
    if (this.state !== 'listen' && this.state !== 'capture') return;
    if (this.paused) return this.finish(null);
    const L = this.L;
    const t = fr.t;
    if (t < L.start) return;
    const o = this.o;

    if (this.state === 'listen') {
      if (voiced) {
        if (L.voicedRun === 0) L.firstVoicedOfRun = t;
        L.voicedRun++;
        if (L.voicedRun >= 3) {
          L.onset = L.firstVoicedOfRun;
          this.state = 'capture';
          this.cb.onCapture?.();
        }
      } else L.voicedRun = 0;
      if (this.state === 'listen') {
        if (t - L.start > o.timeLimit) this.finish(this.evaluate());
        return;
      }
    }

    L.frames.push({ t, v: voiced, c: voiced ? cents : null });
    if (voiced) {
      L.lastVoiced = t;
      const dev = this.devOf(cents);
      if (Math.abs(dev) <= this.tol) {
        if (L.runStart == null) L.runStart = t;
        L.lastInTol = t;
        if (L.landed == null && t - L.runStart >= LAND_RUN) {
          L.landed = L.runStart;
          this.cb.onLanded?.();
        }
      } else if (L.landed == null) L.runStart = null;
    } else if (L.runStart != null && L.landed == null && t - (L.lastInTol ?? t) > 0.08) {
      L.runStart = null;
    }

    const lastV = L.lastVoiced ?? L.onset;
    if (L.landed != null && t - L.landed >= o.hold) return this.finish(this.evaluate());
    if (!voiced && t - lastV >= 0.6) {
      if (lastV - L.onset < 0.3) {
        this.state = 'listen';
        L.frames = [];
        L.onset = null;
        L.voicedRun = 0;
        L.runStart = null;
        return;
      }
      return this.finish(this.evaluate());
    }
    if (L.landed == null && t - L.start > o.timeLimit + Math.min(o.hold, 4)) return this.finish(this.evaluate());
  }

  skip() {
    if (this.state === 'listen' || this.state === 'capture') this.finish({ ...this.base(), verdict: 'skipped' });
  }

  finish(result) {
    if (!this._resolve) return;
    this.state = 'judged';
    const r = this._resolve;
    this._resolve = null;
    r(result);
  }

  base() {
    const t = this.trial;
    return { swar: t.swar, oct: t.oct, label: t.label, pos: t.pos, tol: this.tol, stretch: t.stretch || null };
  }

  evaluate() {
    const L = this.L;
    const vf = L.frames.filter((f) => f.v);
    const base = this.base();
    if (L.onset == null || vf.length < 8) return { ...base, verdict: 'silent' };

    let dev, sd, drift = 0, landingTime = null, approach = 'direct';
    const settled = L.landed != null;
    if (settled) {
      const segF = vf.filter((f) => f.t >= L.landed && f.t <= L.landed + this.o.hold);
      const seg = segF.map((f) => this.devOf(f.c));
      dev = median(seg);
      sd = trimmedStd(seg);
      drift = slope(segF.map((f) => f.t), seg) * this.o.hold;
      landingTime = L.landed - L.onset;
      const init = vf.filter((f) => f.t <= L.onset + 0.12).map((f) => this.devOf(f.c));
      const im = median(init);
      if (landingTime > 0.15 && init.length) {
        if (im < -this.tol) approach = 'below';
        else if (im > this.tol) approach = 'above';
      }
    } else {
      const lastV = vf[vf.length - 1].t;
      const from = L.onset + Math.max(0.3, 0.4 * (lastV - L.onset));
      let steady = vf.filter((f) => f.t >= from);
      if (steady.length < 5) steady = vf;
      const ds = steady.map((f) => this.devOf(f.c));
      dev = median(ds);
      sd = trimmedStd(ds);
    }

    const near = nearestSwar(this.trial.pos + dev);
    const sameSwar = near.swar.id === this.trial.swar.id && (near.oct === this.trial.oct || !this.o.strictOctave);
    let verdict;
    if (!sameSwar) verdict = 'wrong';
    else if (Math.abs(dev) <= this.tol && settled) verdict = 'hit';
    else verdict = 'off';

    return {
      ...base,
      verdict,
      dev,
      sd,
      drift,
      settled,
      landingTime,
      approach,
      sung: { swar: near.swar, oct: near.oct, label: label(near.swar, near.oct), dev: near.dev },
    };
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

export function steadinessLabel(sd) {
  if (sd == null) return '';
  if (sd < 6) return 'rock steady';
  if (sd < 12) return 'steady';
  if (sd < 20) return 'slight wobble';
  return 'unsteady';
}
