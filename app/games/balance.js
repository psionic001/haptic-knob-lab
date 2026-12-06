'use strict';
// Balance Pole (5 Dec, invented demo). Balance a pole standing on a cart, like balancing a broom on your hand.
// Knob A slides the cart left and right (knob B its own cart in the two-pole game). Real pendulum physics: a uniform
// pole on a pivot, real gravity, and the cart's acceleration from your hand. Feel: the pole pushes back on the cart
// through the pivot (you feel it start to fall before you see it), gusts of wind, and stops at the track ends.
(() => {
  const G = window.HKG; if (!G) return;
  const { TAU, d2r, r2d, clamp, COL, text } = G;
  const g0 = 9.81, TRACK = 0.6;
  const pole = () => ({ th: (Math.random() - 0.5) * 0.06, w: 0, x: 0, v: 0, acc: 0, up: 0, best: 0, falls: 0, down: 0, gust: 0 });
  G.register({
    idx: 9, name: 'Balance Pole', sub: 'Keep the pole upright', knobs: ['cart (pole 1)', 'cart (pole 2, two-pole game)'],
    icon: '<path d="M12 3l-2 13"/><rect x="5" y="16" width="12" height="3" rx="1"/><circle cx="8" cy="20.5" r="1"/><circle cx="14" cy="20.5" r="1"/><path d="M2 22h20"/>',
    desc: 'Balance a pole on a cart, like a broom on your hand. Knob A slides the cart left and right; catch the pole by moving under it. Real pendulum physics: the shorter the pole, the faster it falls. You feel the pole push on the cart through the knob before you see it fall. In the two-pole game knob B balances a second pole at the same time.',
    params: [
      { k: 'two', label: 'Game', type: 'choice', options: [{ v: 0, label: 'One pole (A)' }, { v: 1, label: 'Two poles (A and B)' }], def: 0, restart: true },
      { k: 'top', label: 'Weight on top of the pole (pole is 1 kg)', min: 0, max: 5, step: 0.25, def: 0, unit: ' kg' },
      { k: 'len', label: 'Pole length (longer = easier)', min: 0.3, max: 2, step: 0.05, def: 1.2, unit: ' m' },
      { k: 'gain', label: 'Cart travel per knob turn', min: 0.1, max: 1, step: 0.05, def: 0.4, unit: ' m' },
      { k: 'wind', label: 'Gusts', min: 0, max: 100, step: 1, def: 20, unit: '%' },
      { k: 'push', label: 'Pole push feel', min: 0, max: 100, step: 1, def: 50, unit: '%' }],
    create(P, io) { return { p: [pole(), pole()], t: 0, a0: io.a, b0: io.b }; },
    step(s, dt, io) {
      const P = io.P, Lp = P.len, n = P.two ? 2 : 1;
      // pole (1 kg, uniform) + a weight on top: M1 = first moment about the pivot, I = moment of inertia
      const mt = P.top || 0, M1 = Lp / 2 + mt * Lp, I = Lp * Lp / 3 + mt * Lp * Lp, kk = M1 / I;   // kk = 1.5/L with no weight
      s.M1 = M1;
      s.t += dt;
      for (let k = 0; k < n; k++) {
        const q = s.p[k], kn = k ? io.b - s.b0 : io.a - s.a0;
        const x = clamp(kn / TAU * P.gain, -TRACK, TRACK);
        const v = (x - q.x) / Math.max(dt, 1e-3);
        q.acc += ((v - q.v) / Math.max(dt, 1e-3) - q.acc) * clamp(dt / 0.03, 0, 1);  // smoothed cart acceleration
        q.x = x; q.v = v;
        if (q.down > 0) { q.down -= dt; if (q.down <= 0) Object.assign(q, pole(), { x, falls: q.falls, best: q.best }); continue; }
        if (Math.random() < dt * 0.35 * P.wind / 100) q.gust = (Math.random() - 0.5) * 2.2 * P.wind / 100;
        q.gust *= Math.exp(-dt / 0.4);
        const m = Math.ceil(dt / 0.001), h = dt / m;
        for (let i = 0; i < m; i++) {
          const al = kk * g0 * Math.sin(q.th) - kk * q.acc * Math.cos(q.th) + q.gust * kk / 1.5;
          q.w += al * h; q.th += q.w * h;
          q.alg = kk * g0 * Math.sin(q.th) + q.gust * kk / 1.5;             // the pole's own fall (felt part, below)
        }
        q.up += dt; q.best = Math.max(q.best, q.up);
        if (Math.abs(q.th) > d2r(70)) { q.falls++; q.down = 1.5; q.up = 0; G.buzz(k ? 'B' : 'A', 0.2, 40, 250); G.tap(k ? 'B' : 'A', 0.7, 50, q.th > 0 ? 1 : -1); }
      }
    },
    draw(g, r, s, io) {
      const P = io.P, n = P.two ? 2 : 1, W = r.w - 16, H = r.h - 80, L = r.x + 8, top = r.y + 6;
      g.fillStyle = '#0b1226'; G.panel(g, L, top, W, H, 10); g.fill();
      for (let k = 0; k < n; k++) {
        const q = s.p[k], cw = W / n, cx = L + cw * k + cw / 2, gy = top + H - 34, sc = Math.min(cw / (2 * TRACK + 0.4), (H - 60) / (P.len + 0.2));
        g.strokeStyle = '#334155'; g.lineWidth = 4; g.beginPath(); g.moveTo(cx - TRACK * sc - 20, gy + 14); g.lineTo(cx + TRACK * sc + 20, gy + 14); g.stroke();
        g.fillStyle = '#475569'; g.fillRect(cx - TRACK * sc - 26, gy - 6, 6, 22); g.fillRect(cx + TRACK * sc + 20, gy - 6, 6, 22);
        const x = cx + q.x * sc, col = k ? COL.violet : COL.teal;
        g.fillStyle = col; G.panel(g, x - 26, gy - 4, 52, 16, 4); g.fill();
        const tx = x + Math.sin(q.th) * P.len * sc, ty = gy - 4 - Math.cos(q.th) * P.len * sc;
        g.strokeStyle = q.down > 0 ? COL.red : '#f8fafc'; g.lineWidth = 6; g.lineCap = 'round'; g.beginPath(); g.moveTo(x, gy - 4); g.lineTo(tx, ty); g.stroke();
        g.fillStyle = '#f59e0b'; g.beginPath(); g.arc(tx, ty, 7 + 4 * Math.sqrt(P.top || 0), 0, TAU); g.fill();
        if (Math.abs(q.gust) > 0.05) text(g, q.gust > 0 ? 'gust →' : '← gust', cx, top + 60, 13, '#93c5fd', 'center', 700);
        text(g, `${q.up.toFixed(1)} s`, cx, top + 22, 20, col, 'center', 800);
        text(g, `best ${q.best.toFixed(1)} s · falls ${q.falls}`, cx, top + 42, 12, COL.dim, 'center', 700);
      }
    },
    feel(s, io) {
      const P = io.P, n = P.two ? 2 : 1, span = TRACK / P.gain * TAU;
      const out = [];
      for (let k = 0; k < 2; k++) {
        const q = s.p[k], base = k ? s.b0 : s.a0, f = { lo: base - span, hi: base + span, wk: 0.8, c: 0.05 };
        if (k < n && q.down <= 0) {
          // horizontal push of the pole on the cart (pole mass ~1 kg, scaled to the cap): -m (L/2)(al cos - w^2 sin)
          // (only the pole's own falling and swinging: the part due to your hand's acceleration would come back
          // through the screen's 60 Hz loop late and make the knob ring)
          const Fh = -(s.M1 || P.len / 2) * ((q.alg || 0) * Math.cos(q.th) - q.w * q.w * Math.sin(q.th));
          f.bias = Math.round(clamp(Fh * 0.06 * P.push / 100, -0.3, 0.3) * 1000) / 1000;   // + = pushes the cart (knob) clockwise
        }
        if (k >= n) { f.lo = null; f.hi = null; }
        out.push(f);
      }
      return out;
    },
  });
})();
