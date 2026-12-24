// The swar ladder: a scrolling pitch trace over horizontal swar lines.
// Optional guide bars show the notes you should sing (timed exercises), with
// upcoming notes visible to the right of the "now" line.
import { SWARS, label, nearestSwar } from './swar.js';

const COLORS = {
  bg: '#14121c',
  sa: '#f2a541',
  shuddha: 'rgba(235,228,214,0.30)',
  vikrit: 'rgba(235,228,214,0.13)',
  label: 'rgba(235,228,214,0.75)',
  labelDim: 'rgba(235,228,214,0.42)',
  band: 'rgba(242,165,65,0.16)',
  bandEdge: 'rgba(242,165,65,0.55)',
  guide: 'rgba(235,228,214,0.16)',
  guideNow: 'rgba(242,165,65,0.38)',
  nowLine: 'rgba(242,165,65,0.6)',
  good: '#6fd08c',
  off: '#f07b5a',
  free: '#8fb7ff',
};

export class Ladder {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.frames = [];
    this.span = 6; // seconds of past visible
    this.nowFrac = 1; // where "now" sits horizontally (1 = right edge)
    this.guide = null; // [{t0, t1, pos}]
    this.target = null;
    this.tol = 25;
    this.lo = -550;
    this.hi = 1450;
    this.frozenAt = null;
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  resize() {
    const dpr = window.devicePixelRatio || 1;
    const r = this.canvas.getBoundingClientRect();
    this.w = Math.max(1, r.width);
    this.h = Math.max(1, r.height);
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  setRange(lo, hi) {
    this.lo = lo;
    this.hi = hi;
  }

  clear() {
    this.frames = [];
  }

  push(t, cents) {
    this.frames.push({ t, c: cents });
    const cutoff = t - this.span - 1;
    let i = 0;
    while (i < this.frames.length && this.frames[i].t < cutoff) i++;
    if (i > 0) this.frames.splice(0, i);
    if (cents != null) {
      if (cents < this.lo + 60) this.lo = Math.max(-2500, cents - 150);
      if (cents > this.hi - 60) this.hi = Math.min(3700, cents + 150);
    }
  }

  freeze(t) { this.frozenAt = t; }
  unfreeze() { this.frozenAt = null; }

  y(c) {
    return this.h - ((c - this.lo) / (this.hi - this.lo)) * this.h;
  }

  draw(now) {
    const ctx = this.ctx, w = this.w, h = this.h;
    if (this.frozenAt != null) now = this.frozenAt;
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, w, h);
    const left = 46;
    const nowX = left + (w - left) * this.nowFrac;
    const pps = ((w - left) * this.nowFrac) / this.span;
    const x = (t) => nowX - (now - t) * pps;
    const pxPerCent = h / (this.hi - this.lo);
    const showVikrit = pxPerCent * 70 > 9;

    if (this.target != null) {
      const y1 = this.y(this.target + this.tol), y2 = this.y(this.target - this.tol);
      ctx.fillStyle = COLORS.band;
      ctx.fillRect(left, y1, w - left, y2 - y1);
      ctx.strokeStyle = COLORS.bandEdge;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(left, y1); ctx.lineTo(w, y1);
      ctx.moveTo(left, y2); ctx.lineTo(w, y2);
      ctx.stroke();
    }

    ctx.font = '600 13px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    for (let o = -2; o <= 2; o++) {
      for (const s of SWARS) {
        const pos = s.cents + 1200 * o;
        if (pos < this.lo || pos > this.hi) continue;
        const y = this.y(pos);
        const isSa = s.id === 'S';
        const vikrit = s.kind === 'komal' || s.kind === 'teevra';
        ctx.strokeStyle = isSa ? COLORS.sa : vikrit ? COLORS.vikrit : COLORS.shuddha;
        ctx.lineWidth = isSa ? 1.6 : 1;
        ctx.setLineDash(vikrit ? [4, 5] : []);
        ctx.beginPath();
        ctx.moveTo(left, y);
        ctx.lineTo(w, y);
        ctx.stroke();
        if (!vikrit || showVikrit) {
          ctx.fillStyle = isSa ? COLORS.sa : vikrit ? COLORS.labelDim : COLORS.label;
          ctx.fillText(label(s, o), 8, y);
        }
      }
    }
    ctx.setLineDash([]);

    // guide bars
    const G = this.guide;
    if (G) {
      const bh = Math.max(6, this.tol * 2 * pxPerCent);
      for (const g of G) {
        const xa = x(g.t0), xb = x(g.t1);
        if (xb < left || xa > w) continue;
        const cur = now >= g.t0 && now < g.t1;
        ctx.fillStyle = cur ? COLORS.guideNow : COLORS.guide;
        const y = this.y(g.pos);
        ctx.fillRect(Math.max(left, xa + 1), y - bh / 2, Math.min(w, xb - 1) - Math.max(left, xa + 1), bh);
      }
    }
    if (this.nowFrac < 1) {
      ctx.strokeStyle = COLORS.nowLine;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(nowX, 0);
      ctx.lineTo(nowX, h);
      ctx.stroke();
    }

    // trace
    const F = this.frames;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    let gi = 0;
    for (let i = 1; i < F.length; i++) {
      const a = F[i - 1], b = F[i];
      if (a.c == null || b.c == null) continue;
      if (b.t - a.t > 0.05 || Math.abs(b.c - a.c) > 180) continue;
      if (b.t > now) break;
      const xa = x(a.t);
      if (xa < left) continue;
      let col;
      if (G) {
        while (gi < G.length - 1 && G[gi].t1 <= b.t) gi++;
        const g = G[gi];
        col = g && b.t >= g.t0 - 0.15 && Math.abs(b.c - g.pos) <= this.tol ? COLORS.good : COLORS.free;
      } else if (this.target != null) col = Math.abs(b.c - this.target) <= this.tol ? COLORS.good : COLORS.off;
      else col = Math.abs(nearestSwar(b.c).dev) <= this.tol ? COLORS.good : COLORS.free;
      ctx.strokeStyle = col;
      ctx.beginPath();
      ctx.moveTo(xa, this.y(a.c));
      ctx.lineTo(x(b.t), this.y(b.c));
      ctx.stroke();
    }

    const lastF = F[F.length - 1];
    if (lastF && lastF.c != null && now - lastF.t < 0.12 && this.frozenAt == null) {
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(x(lastF.t), this.y(lastF.c), 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
