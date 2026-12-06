'use strict';
// Buzz Wire (5 Dec, psionic001: "steady hand buzz wire game ... Two types"). A wire loop has to travel along a bent wire
// without touching it. The loop's hole is round, so tilting it away from square to the wire makes the gap smaller:
// you have to keep the height right AND keep the loop square to the wire as it bends.
//   Auto:  the loop moves along by itself at a set speed. Knob A = loop height, knob B = loop angle.
//   Drive: knob A drives the loop along the wire (the height follows the wire by itself, a little late, so
//          rushing the bends makes you touch). Knob B = loop angle.
// Feel: the wire is a real obstacle - the knob meets a soft wall where the loop would touch it - and every touch
// buzzes both knobs like the real game's buzzer.
(() => {
  const G = window.HKG; if (!G) return;
  const { TAU, d2r, r2d, clamp, COL, text } = G;
  const WR = 0.012;                                  // wire radius (screen heights)
  function course(seed, wig, L) {
    const R = G.rng(seed), parts = [];
    for (let i = 0; i < 5; i++) parts.push([(0.05 + 0.13 * R()) * (i < 2 ? 1 : 0.5), 0.6 + 2.6 * R() * (1 + i * 0.25), TAU * R()]);
    const env = x => { const e = s => (s <= 0 ? 0 : s >= 1 ? 1 : s * s * (3 - 2 * s)); return e(x / 0.7) * e((L - x) / 0.7); };
    const f = x => { let y = 0; for (const [a, k, p] of parts) y += a * Math.sin(k * x + p); return clamp(y * wig * env(x), -0.36, 0.36); };
    const slope = x => Math.atan2(f(x + 0.004) - f(x - 0.004), 0.008);
    return { f, slope, L };
  }
  G.register({
    idx: 1, name: 'Buzz Wire', sub: 'Steady hands: don’t touch the wire', knobs: ['height (Auto) / drive (Drive)', 'loop angle'],
    icon: '<path d="M2 15c3-7 5 3 8-3s5-6 7 0 3 2 5-1"/><ellipse cx="13.5" cy="10" rx="1.6" ry="3.2" transform="rotate(-25 13.5 10)"/><path d="M14.5 13l1.2 6"/>',
    desc: 'Get the loop from one end of the wire to the other without touching it. Auto: the loop moves along by itself (set the speed); knob A sets its height and knob B its angle. Drive: knob A drives the loop along and the height follows the wire by itself (a little late, so rushing the bends makes you touch); knob B sets the angle. Keep the loop square to the wire: tilted, its hole gets narrower. The wire feels like a soft wall on the knobs, and every touch buzzes.',
    params: [
      { k: 'mode', label: 'Game type', type: 'choice', options: [{ v: 0, label: 'Auto' }, { v: 1, label: 'Drive' }], def: 0, restart: true },
      { k: 'speed', label: 'Auto speed', min: 5, max: 100, step: 1, def: 30, unit: '%' },
      { k: 'loop', label: 'Loop size (bigger = easier)', min: 10, max: 100, step: 1, def: 40, unit: '%' },
      { k: 'wiggle', label: 'Wire bends', min: 10, max: 100, step: 1, def: 55, unit: '%', restart: true },
      { k: 'lag', label: 'Drive: height follow lag', min: 30, max: 600, step: 10, def: 160, unit: ' ms' },
      { k: 'turns', label: 'Knob A turns, bottom to top', min: 0.25, max: 2, step: 0.05, def: 0.6, unit: ' turns' },
      { k: 'wall', label: 'Wire feel (wall)', min: 0, max: 100, step: 1, def: 45, unit: '%' },
      { k: 'seed', label: 'Wire shape number', min: 1, max: 99, step: 1, def: 7, unit: '', restart: true }],
    actions: [{ label: 'New wire shape', fn: (s, P) => { P.seed = 1 + Math.floor(Math.random() * 99); s.restart = true; } }],
    create(P, io) {
      const c = course(P.seed * 7919, 0.35 + 1.3 * P.wiggle / 100, 9);
      return { c, x: 0.25, h: c.f(0.25), t: 0, run: 'count', cnt: 3, touches: 0, touchT: 0, touching: false, flash: 0,
               a0: io.a, x0: 0.25, best: null, trail: [] };
    },
    step(s, dt, io) {
      const P = io.P, c = s.c;
      if (s.restart) { Object.assign(s, this.create(P, io)); return; }
      const r = 0.025 + 0.06 * P.loop / 100;
      s.r = r;
      s.delta = clamp(-io.b, -d2r(85), d2r(85));                        // loop tilt (knob B, 1:1; clockwise knob = clockwise loop, 6 Dec)
      if (s.run === 'count') { s.cnt -= dt; if (s.cnt <= 0) { s.run = 'go'; s.t = 0; s.a0 = io.a; s.x0 = s.x; } }
      const go = s.run === 'go';
      if (P.mode === 0) {
        if (go) s.x = Math.min(c.L - 0.25, s.x + dt * (0.05 + 0.6 * P.speed / 100));
        s.h = clamp(io.a / (P.turns * TAU), -0.5, 0.5) * 0.9;
      } else {
        if (go) s.x = clamp(s.x0 + (io.a - s.a0) * 0.12, 0.25, c.L - 0.25);
        const k = 1 - Math.exp(-dt / (P.lag / 1000));
        s.h += (c.f(s.x) - s.h) * k;
      }
      const phi = c.slope(s.x), e = (s.h - c.f(s.x)) * Math.cos(phi);
      const open = r * Math.abs(Math.cos(s.delta - phi)) - WR;          // half-gap the wire sees through the tilted loop
      s.phi = phi; s.e = e; s.open = open;
      const touch = go && Math.abs(e) > open;
      if (touch && !s.touching) { s.touches++; s.flash = 0.25; G.buzz('A', 0.22, 140, 220); G.buzz('B', 0.22, 140, 220); }
      s.touching = touch;
      if (touch) s.touchT += dt;
      s.flash = Math.max(0, s.flash - dt);
      if (go) { s.t += dt; if (s.x >= c.L - 0.26) { s.run = 'done'; G.tap('A', 0.6, 70, 1); G.tap('B', 0.6, 70, 1); } }
    },
    draw(g, rr, s, io) {
      const c = s.c, H = rr.h - 80, sc = H, top = rr.y + 10, midY = top + H / 2;
      const view = rr.w / sc, camX = clamp(s.x - view * 0.35, 0, Math.max(0, c.L - view));
      const X = x => rr.x + (x - camX) * sc, Y = y => midY - y * sc;
      const bg = g.createLinearGradient(0, top, 0, top + H); bg.addColorStop(0, '#0b1226'); bg.addColorStop(1, '#141c38');
      g.fillStyle = bg; G.panel(g, rr.x + 6, top, rr.w - 12, H, 12); g.fill();
      if (s.flash > 0) { g.fillStyle = `rgba(239,68,68,${s.flash})`; G.panel(g, rr.x + 6, top, rr.w - 12, H, 12); g.fill(); }
      // posts at both ends
      g.fillStyle = '#5b4636';
      for (const px of [0.1, c.L - 0.1]) { g.fillRect(X(px) - 6, Y(c.f(px)) - 4, 12, top + H - Y(c.f(px)) + 4); }
      // the loop, back half first (behind the wire)
      const r = s.r || 0.06, lx = X(s.x), ly = Y(s.h), ux = Math.sin(s.delta || 0), uy = Math.cos(s.delta || 0);
      const loop = (a0, a1) => { g.beginPath(); g.ellipse(lx, ly, r * sc * 0.28, r * sc, -(s.delta || 0), a0, a1); g.stroke(); };
      g.lineWidth = 5; g.strokeStyle = s.touching ? '#ef4444' : '#a78bfa';
      loop(Math.PI / 2, Math.PI * 1.5);
      // wire
      g.strokeStyle = '#d4a24c'; g.lineWidth = WR * sc * 2; g.lineCap = 'round'; g.beginPath();
      for (let x = Math.max(0.1, camX - 0.1); x <= Math.min(c.L - 0.1, camX + view + 0.1); x += 0.01) {
        const px = X(x), py = Y(c.f(x)); x === Math.max(0.1, camX - 0.1) ? g.moveTo(px, py) : g.lineTo(px, py);
      }
      g.stroke();
      g.strokeStyle = 'rgba(255,240,200,.5)'; g.lineWidth = 1.5; g.stroke();
      // front half of the loop (the handle was removed 6 Dec, psionic001: "remove the stick/handle")
      g.lineWidth = 5; g.strokeStyle = s.touching ? '#ef4444' : '#a78bfa';
      loop(-Math.PI / 2, Math.PI / 2);
      // HUD
      const P = io.P;
      text(g, P.mode === 0 ? 'AUTO' : 'DRIVE', rr.x + 26, top + 22, 13, COL.amber, 'left', 800);
      text(g, `Time ${s.t.toFixed(1)} s`, rr.x + 26, top + 44, 14, '#e6ecf8', 'left', 700);
      text(g, `Touches ${s.touches}`, rr.x + 26, top + 64, 14, s.touches ? COL.red : COL.green, 'left', 700);
      const pct = clamp((s.x - 0.25) / (c.L - 0.51), 0, 1);
      g.fillStyle = '#22304f'; g.fillRect(rr.x + rr.w * 0.3, top + 18, rr.w * 0.4, 6);
      g.fillStyle = COL.teal; g.fillRect(rr.x + rr.w * 0.3, top + 18, rr.w * 0.4 * pct, 6);
      const tilt = r2d((s.delta || 0) - (s.phi || 0));
      text(g, `Loop off square ${Math.abs(tilt).toFixed(0)}°`, rr.x + rr.w - 26, top + 22, 12, Math.abs(tilt) > 30 ? COL.amber : COL.dim, 'right', 700);
      if (s.run === 'count') text(g, String(Math.ceil(s.cnt)), rr.x + rr.w / 2, midY - 60, 54, COL.amber, 'center', 800);
      if (s.run === 'done') G.banner(g, rr, s.touches ? `Done: ${s.touches} touch${s.touches > 1 ? 'es' : ''}, ${s.t.toFixed(1)} s` : `Clean run! ${s.t.toFixed(1)} s`,
        'New game to try again (faster speed = more skill)', s.touches ? COL.amber : COL.green);
    },
    feel(s, io) {
      const P = io.P, c = s.c, wk = 0.6 * P.wall / 100;
      const A = { wk }, B = { wk, c: 0.05 };
      if (s.run === 'go' && s.open > 0) {
        const cl = s.open / Math.max(0.2, Math.cos(s.phi));            // vertical half-gap
        if (P.mode === 0 && wk > 0) {
          const kH = 0.9 / (P.turns * TAU), f = c.f(s.x);
          A.lo = (f - cl) / kH; A.hi = (f + cl) / kH;
        }
        const q = (Math.abs(s.e) + WR) / s.r;
        if (q < 1 && wk > 0) { const m = Math.acos(q); B.lo = -(s.phi + m); B.hi = -(s.phi - m); }   // knob B = -delta
      }
      if (P.mode === 1) { A.f = 0.05; A.c = 0.15; A.det = 24; A.detA = 0.05; }
      if (B.lo === undefined) { B.lo = -d2r(88); B.hi = d2r(88); }
      if (A.lo === undefined && P.mode === 0) { A.lo = -P.turns * TAU * 0.56; A.hi = P.turns * TAU * 0.56; }
      if (s.touching) { A.rum = 0.5; A.rumHz = 120; B.rum = 0.5; B.rumHz = 120; }
      return [A, B];
    },
  });
})();
