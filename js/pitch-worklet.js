// RiyaazGuru pitch detector — runs on the audio thread (AudioWorklet).
// YIN algorithm (de Cheveigné & Kawahara 2002) with parabolic interpolation.
// Input is decimated to ~24 kHz to keep CPU low; a new pitch estimate is
// posted every ~6 ms, timestamped in AudioContext time so the main thread
// can judge timing exactly, independent of display lag.

const YIN_THRESHOLD = 0.15;
const SILENCE_RMS = 0.0012;

class PitchProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = (options && options.processorOptions) || {};
    this.decim = sampleRate >= 88000 ? 4 : sampleRate >= 32000 ? 2 : 1;
    this.sr = sampleRate / this.decim;
    const minF = o.minF || 60;
    const maxF = o.maxF || 1400;
    this.tauMax = Math.ceil(this.sr / minF);
    this.tauMin = Math.max(2, Math.floor(this.sr / maxF));
    this.W = Math.round(this.sr * (o.windowSec || 0.022)); // integration window
    this.N = this.W + this.tauMax + 2;
    this.ring = new Float32Array(this.N);
    this.frame = new Float32Array(this.N);
    this.d = new Float32Array(this.tauMax + 2);
    this.pos = 0;
    this.count = 0;
    this.hop = Math.max(1, Math.round(this.sr * (o.hopSec || 0.006)));
    this.sinceHop = 0;
    this.acc = 0;
    this.accN = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const ch = input[0];
    const n = ch.length;
    for (let i = 0; i < n; i++) {
      this.acc += ch[i];
      if (++this.accN === this.decim) {
        const s = this.acc / this.decim;
        this.acc = 0;
        this.accN = 0;
        this.ring[this.pos] = s;
        if (++this.pos === this.N) this.pos = 0;
        if (this.count < this.N) this.count++;
        if (++this.sinceHop >= this.hop) {
          this.sinceHop = 0;
          if (this.count === this.N) this.analyze(currentTime + (i + 1) / sampleRate);
        }
      }
    }
    return true;
  }

  analyze(endTime) {
    const N = this.N, x = this.frame, ring = this.ring;
    let p = this.pos;
    let mean = 0;
    for (let i = 0; i < N; i++) {
      const v = ring[p];
      x[i] = v;
      mean += v;
      if (++p === N) p = 0;
    }
    mean /= N;
    let ss = 0;
    for (let i = 0; i < N; i++) {
      x[i] -= mean;
      ss += x[i] * x[i];
    }
    const rms = Math.sqrt(ss / N);
    const t = endTime - (N / 2) / this.sr;
    if (rms < SILENCE_RMS) {
      this.port.postMessage({ t, f: 0, c: 0, r: rms });
      return;
    }

    const W = this.W, tauMax = this.tauMax, d = this.d;
    // Difference function
    for (let tau = 1; tau <= tauMax; tau++) {
      let s = 0;
      for (let j = 0; j < W; j++) {
        const v = x[j] - x[j + tau];
        s += v * v;
      }
      d[tau] = s;
    }
    // Cumulative mean normalized difference
    d[0] = 1;
    let run = 0;
    for (let tau = 1; tau <= tauMax; tau++) {
      run += d[tau];
      d[tau] = run > 0 ? (d[tau] * tau) / run : 1;
    }
    // First dip below threshold, then walk to its local minimum
    let tau = -1;
    for (let k = this.tauMin; k < tauMax; k++) {
      if (d[k] < YIN_THRESHOLD) {
        while (k + 1 < tauMax && d[k + 1] < d[k]) k++;
        tau = k;
        break;
      }
    }
    if (tau < 0) {
      let best = this.tauMin;
      for (let k = this.tauMin + 1; k < tauMax; k++) if (d[k] < d[best]) best = k;
      tau = best;
    }
    const conf = Math.max(0, Math.min(1, 1 - d[tau]));
    let tf = tau;
    if (tau > 1 && tau < tauMax) {
      const s0 = d[tau - 1], s1 = d[tau], s2 = d[tau + 1];
      const den = s0 + s2 - 2 * s1;
      if (den !== 0) tf = tau + (0.5 * (s0 - s2)) / den;
    }
    this.port.postMessage({ t, f: this.sr / tf, c: conf, r: rms });
  }
}

registerProcessor('pitch-processor', PitchProcessor);
