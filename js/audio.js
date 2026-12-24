// Audio engine: microphone (or a synthetic test voice) -> pitch worklet.

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.listeners = new Set();
    this.last = null;
    this.stream = null;
    this.src = null;
    this.test = false;
  }

  on(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  now() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  get running() {
    return !!this.ctx;
  }

  async start({ deviceId = '', test = false } = {}) {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC({ latencyHint: 'interactive' });
    this.ctx = ctx;
    await ctx.audioWorklet.addModule(new URL('./pitch-worklet.js', import.meta.url));
    this.node = new AudioWorkletNode(ctx, 'pitch-processor', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: 'explicit',
      channelInterpretation: 'speakers',
    });
    const sink = ctx.createGain();
    sink.gain.value = 0;
    this.node.connect(sink).connect(ctx.destination);
    this.node.port.onmessage = (e) => {
      const fr = e.data;
      this.last = fr;
      for (const l of this.listeners) l(fr);
    };
    this.test = test;
    if (test) this._setupTest();
    else await this._openMic(deviceId);
    if (ctx.state === 'suspended') await ctx.resume();
  }

  async _openMic(deviceId) {
    const audio = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: 1,
    };
    if (deviceId) audio.deviceId = { exact: deviceId };
    this.stream = await navigator.mediaDevices.getUserMedia({ audio });
    this.src = this.ctx.createMediaStreamSource(this.stream);
    this.src.connect(this.node);
  }

  async switchMic(deviceId) {
    if (!this.ctx || this.test) return;
    if (this.src) this.src.disconnect();
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    await this._openMic(deviceId);
  }

  async listMics() {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter((d) => d.kind === 'audioinput');
  }

  // Reference tone with a few harmonics so it sounds less like a beep.
  playTone(freq, dur = 1.2, vol = 0.22) {
    if (!this.ctx) return Promise.resolve();
    const ctx = this.ctx;
    const t0 = ctx.currentTime + 0.02;
    const osc = ctx.createOscillator();
    const n = 8;
    const real = new Float32Array(n), imag = new Float32Array(n);
    const amps = [0, 1, 0.5, 0.33, 0.2, 0.12, 0.08, 0.05];
    for (let k = 1; k < n; k++) imag[k] = amps[k];
    osc.setPeriodicWave(ctx.createPeriodicWave(real, imag));
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.05);
    g.gain.setValueAtTime(vol, t0 + dur - 0.2);
    g.gain.linearRampToValueAtTime(0, t0 + dur);
    osc.connect(g).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
    return new Promise((res) => (osc.onended = res));
  }

  // Metronome clicks at exact AudioContext times. Returns a cancel function.
  scheduleClicks(clicks, vol = 0.35) {
    if (!this.ctx) return () => {};
    const ctx = this.ctx;
    const nodes = [];
    for (const c of clicks) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = c.accent ? 1760 : 1175;
      const g = ctx.createGain();
      const v = vol * (c.soft ? 0.55 : 1) * (c.accent ? 1.2 : 1);
      g.gain.setValueAtTime(0, c.t);
      g.gain.linearRampToValueAtTime(v, c.t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0005, c.t + 0.045);
      osc.connect(g).connect(ctx.destination);
      osc.start(c.t);
      osc.stop(c.t + 0.06);
      nodes.push(osc);
    }
    return () => nodes.forEach((n) => { try { n.stop(); } catch {} });
  }

  // ---- Test mode: synthetic voice controllable from the console ----
  _setupTest() {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const n = 14;
    const real = new Float32Array(n), imag = new Float32Array(n);
    for (let k = 1; k < n; k++) imag[k] = 1 / k;
    osc.setPeriodicWave(ctx.createPeriodicWave(real, imag));
    osc.frequency.value = 130.81;
    const vib = ctx.createOscillator();
    const vibGain = ctx.createGain();
    vib.frequency.value = 5.5;
    vibGain.gain.value = 0;
    vib.connect(vibGain).connect(osc.detune);
    const g = ctx.createGain();
    g.gain.value = 0;
    const noise = ctx.createBufferSource();
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * 0.002;
    noise.buffer = nb;
    noise.loop = true;
    noise.connect(this.node);
    osc.connect(g).connect(this.node);
    osc.start();
    vib.start();
    noise.start();
    const set = (f, level = 0.08) => {
      const t = ctx.currentTime;
      osc.frequency.cancelScheduledValues(t);
      osc.frequency.setValueAtTime(f, t);
      g.gain.setTargetAtTime(level, t, 0.01);
    };
    window.__test = {
      tone: set,
      off: () => g.gain.setTargetAtTime(0, ctx.currentTime, 0.01),
      glide: (from, to, dur, level = 0.08) => {
        const t = ctx.currentTime;
        osc.frequency.cancelScheduledValues(t);
        osc.frequency.setValueAtTime(from, t);
        osc.frequency.exponentialRampToValueAtTime(to, t + dur);
        g.gain.setTargetAtTime(level, t, 0.01);
      },
      vibrato: (cents) => (vibGain.gain.value = cents),
      // events: [{t: AudioContext time, f: Hz or 0 for silence}]
      schedule: (events, level = 0.08) => {
        const t = ctx.currentTime;
        osc.frequency.cancelScheduledValues(t);
        g.gain.cancelScheduledValues(t);
        for (const e of events) {
          if (e.f > 0) {
            osc.frequency.setValueAtTime(e.f, e.t);
            g.gain.setTargetAtTime(level, e.t, 0.005);
          } else g.gain.setTargetAtTime(0, e.t, 0.005);
        }
      },
      engine: this,
    };
  }
}
