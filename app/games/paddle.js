'use strict';
// Paddle Ball (5 Dec, psionic001: "Pong style game with two motors"). Two players, one knob each: knob A moves the left
// paddle, knob B the right. Feel: a hard stop at each end of the paddle's travel, light drag, and a sharp knock on
// your knob every time the ball hits your paddle (harder the faster the ball).
(() => {
  const G = window.HKG; if (!G) return;
  const { TAU, d2r, clamp, COL, text } = G;
  const PH = 0.2, PW = 0.018, BR = 0.014;           // paddle height, width, ball radius (court heights)
  G.register({
    idx: 5, name: 'Paddle Ball', sub: 'Two players, one ball', knobs: ['left paddle', 'right paddle'],
    icon: '<path d="M4 6v7M20 11v7"/><circle cx="12" cy="9" r="1.6"/><path d="M12 3v2M12 19v2M12 11v2M12 15v2"/>',
    desc: 'Two players, one knob each. Knob A moves the left paddle, knob B the right; turn clockwise to go up. Miss the ball and the other player scores. Every hit knocks your knob (harder as the ball speeds up), and each paddle stops hard at the top and bottom of the court.',
    params: [
      { k: 'travel', label: 'Knob turn, bottom to top', min: 60, max: 360, step: 10, def: 160, unit: '°' },
      { k: 'speed', label: 'Ball speed', min: 20, max: 100, step: 1, def: 45, unit: '%' },
      { k: 'win', label: 'Points to win', min: 3, max: 15, step: 1, def: 7, unit: '' },
      { k: 'hit', label: 'Hit knock', min: 0, max: 100, step: 1, def: 70, unit: '%' },
      { k: 'drag', label: 'Paddle drag', min: 0, max: 100, step: 1, def: 25, unit: '%' }],
    create() { return { sA: 0, sB: 0, ball: null, serveT: 1.2, serveTo: Math.random() < 0.5 ? -1 : 1, win: '', trail: [], flash: 0 }; },
    step(s, dt, io) {
      const P = io.P, tr = d2r(P.travel);
      const py = a => clamp(0.5 - a / tr, 0, 1) * (1 - PH) + PH / 2;        // clockwise = up (court y grows down)
      s.pA = py(io.a); s.pB = py(io.b);
      if (s.win) return;
      s.flash = Math.max(0, s.flash - dt);
      if (!s.ball) {
        s.serveT -= dt;
        if (s.serveT <= 0) {
          const v = 0.55 + 0.9 * P.speed / 100, ang = (Math.random() - 0.5) * 0.9;
          s.ball = { x: 0.5 * 16 / 9, y: 0.5, vx: s.serveTo * v * Math.cos(ang), vy: v * Math.sin(ang), v };
        }
        return;
      }
      const b = s.ball, W = 16 / 9, n = Math.ceil(dt / 0.002);
      for (let i = 0; i < n; i++) {
        const h = dt / n;
        b.x += b.vx * h; b.y += b.vy * h;
        if (b.y < BR) { b.y = BR; b.vy = Math.abs(b.vy); }
        if (b.y > 1 - BR) { b.y = 1 - BR; b.vy = -Math.abs(b.vy); }
        for (const [side, x, pyv, K] of [[-1, 0.035, s.pA, 'A'], [1, W - 0.035, s.pB, 'B']]) {
          const face = x - side * PW / 2;
          if (b.vx * side > 0 && Math.abs(b.x - face) < BR + 0.004 && Math.abs(b.y - pyv) < PH / 2 + BR) {
            const off = (b.y - pyv) / (PH / 2);                              // -1 top .. +1 bottom
            b.v = Math.min(b.v * 1.05, 3.2);
            const ang = clamp(off, -1, 1) * 1.0;
            b.vx = -side * b.v * Math.cos(ang); b.vy = b.v * Math.sin(ang);
            b.x = face - side * (BR + 0.005);
            const amp = (P.hit / 100) * clamp(0.45 + 0.4 * (b.v - 0.6), 0.45, 1);
            if (amp > 0) G.tap(K, amp, 90, side < 0 ? -1 : 1);
            s.flash = 0.08; s.hitK = K;
          }
        }
        if (b.x < -0.05 || b.x > W + 0.05) {
          const toB = b.x < 0;
          if (toB) s.sB++; else s.sA++;
          s.ball = null; s.serveT = 1.1; s.serveTo = toB ? -1 : 1; s.trail = [];
          if (s.sA >= P.win || s.sB >= P.win) { s.win = s.sA > s.sB ? 'A' : 'B'; G.buzz(s.win === 'A' ? 'B' : 'A', 0.12, 45, 300); }
          break;
        }
      }
      if (s.ball) { s.trail.push([b.x, b.y]); if (s.trail.length > 14) s.trail.shift(); }
    },
    draw(g, r, s) {
      const W = 16 / 9, ch = Math.min(r.h - 86, (r.w - 30) / W), cw = ch * W, cx = r.x + (r.w - cw) / 2, cy = r.y + 8;
      const X = x => cx + x * ch, Y = y => cy + y * ch;
      g.fillStyle = '#060b18'; G.panel(g, cx, cy, cw, ch, 10); g.fill();
      g.strokeStyle = '#22304f'; g.lineWidth = 2; g.stroke();
      g.setLineDash([8, 10]); g.strokeStyle = '#2c3a5e'; g.beginPath(); g.moveTo(X(W / 2), cy + 6); g.lineTo(X(W / 2), cy + ch - 6); g.stroke(); g.setLineDash([]);
      text(g, String(s.sA), X(W / 2) - 60, cy + 40, 40, COL.teal, 'center', 800);
      text(g, String(s.sB), X(W / 2) + 60, cy + 40, 40, COL.violet, 'center', 800);
      for (const [x, pyv, col, K] of [[0.035, s.pA, COL.teal, 'A'], [W - 0.035, s.pB, COL.violet, 'B']]) {
        g.fillStyle = s.flash > 0 && s.hitK === K ? '#ffffff' : col;
        g.shadowColor = col; g.shadowBlur = 12;
        G.panel(g, X(x) - PW * ch / 2, Y(pyv - PH / 2), PW * ch, PH * ch, 4); g.fill();
        g.shadowBlur = 0;
      }
      s.trail.forEach((p, i) => { g.fillStyle = `rgba(255,255,255,${(i / s.trail.length) * 0.25})`; g.beginPath(); g.arc(X(p[0]), Y(p[1]), BR * ch * 0.8, 0, TAU); g.fill(); });
      if (s.ball) { g.fillStyle = '#ffffff'; g.shadowColor = '#fff'; g.shadowBlur = 10; g.beginPath(); g.arc(X(s.ball.x), Y(s.ball.y), BR * ch, 0, TAU); g.fill(); g.shadowBlur = 0; }
      if (s.win) G.banner(g, r, `Player ${s.win} wins ${Math.max(s.sA, s.sB)} – ${Math.min(s.sA, s.sB)}`, 'Press New game to play again', s.win === 'A' ? COL.teal : COL.violet);
      else if (!s.ball) text(g, 'Serve…', X(W / 2), Y(0.5), 16, COL.dim);
    },
    feel(s, io) {
      const P = io.P, tr = d2r(P.travel), d = P.drag / 100;
      const f = { lo: -tr / 2, hi: tr / 2, wk: 0.8, f: 0.06 * d, c: 0.25 * d };
      return [f, Object.assign({}, f)];
    },
  });
})();
