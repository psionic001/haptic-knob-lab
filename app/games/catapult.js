'use strict';
// Catapult (5 Dec, psionic001: "an angry pigs style launch game, one knob pulls back spring, other knob, also springy does
// the angle to shoot say balls into a target"). My own take: melons sitting on stacks of crates.
// Knob A winds back the catapult's spring (clockwise; the further, the harder it pulls back and the faster the
// stone). Let go of knob A to fire: the arm slams into its stop. Knob B sets the launch angle and springs back to
// 45° when you let go, so you hold the angle with one hand and fire with the other. Real gravity, no air drag.
// A fast stone smashes crates; melons burst when hit or when they fall far enough.
(() => {
  const G = window.HKG; if (!G) return;
  const { TAU, d2r, r2d, clamp, COL, text } = G;
  const g0 = 9.81, VMAX = 27, CR = 0.5, MR = 0.36, SR = 0.22, X0 = 2, Y0 = 2.2;
  function level(n) {
    const R = G.rng(n * 7349 + 3), crates = [], melons = [];
    const towers = 2 + Math.min(2, Math.floor(n / 2));
    for (let i = 0; i < towers; i++) {
      const x = 30 + i * (32 / towers) + R() * 5, h = 1 + Math.floor(R() * (2 + Math.min(3, n)));
      for (let k = 0; k < h; k++) crates.push({ x, y: CR + k * 2 * CR, vy: 0, alive: true });
      melons.push({ x, y: h * 2 * CR + MR, vy: 0, alive: true });
    }
    if (n > 1) melons.push({ x: 26 + R() * 30, y: MR, vy: 0, alive: true });
    return { crates, melons };
  }
  G.register({
    idx: 8, name: 'Catapult', sub: 'Wind it back, aim, let go', knobs: ['wind back (let go to fire)', 'angle (springs back)'],
    icon: '<path d="M3 20h18M6 20l4-9M10 11l9-6"/><circle cx="19.5" cy="4.5" r="1.8"/><path d="M5 20l3-4h6l3 4"/>',
    desc: 'Knob A winds back the spring: the further you turn it, the harder it pulls and the faster the stone flies. Let go of knob A to fire (the arm slams into its stop). Knob B sets the launch angle and springs back to 45° when you let go, so hold the angle with one hand and fire with the other. Burst every melon with 3 stones to reach the next level. Fast stones smash crates, and melons burst if they fall.',
    params: [
      { k: 'spring', label: 'Spring strength', min: 10, max: 70, step: 1, def: 35, unit: '%' },
      { k: 'span', label: 'Knob turn for full wind', min: 60, max: 300, step: 10, def: 180, unit: '°' },
      { k: 'aim', label: 'Angle per knob degree', min: 0.25, max: 1, step: 0.05, def: 0.5, unit: '' },
      { k: 'aimk', label: 'Angle knob spring', min: 0, max: 100, step: 1, def: 40, unit: '%' },
      { k: 'guide', label: 'Aim guide', type: 'choice', options: [{ v: 0, label: 'Off' }, { v: 1, label: 'Short' }], def: 1 }],
    create() { return Object.assign({ lvl: 1, shots: 3, score: 0, stone: null, peak: 0, bits: [], msg: '', msgT: 0, run: 'aim', t: 0 }, level(1)); },
    step(s, dt, io) {
      const P = io.P, pull = clamp(io.a / d2r(P.span), 0, 1.05);
      s.pull = pull; s.ang = clamp(45 + r2d(io.b) * P.aim, 5, 85);
      s.t += dt; s.msgT = Math.max(0, s.msgT - dt);
      if (pull > s.peak) s.peak = pull;
      if (!s.stone && !s.home && s.shots > 0 && s.run === 'aim' && s.peak > 0.1 && pull < s.peak - 0.08 && io.wa < -4) {
        const v = VMAX * Math.min(1, s.peak), a = d2r(s.ang);
        s.stone = { x: X0, y: Y0, vx: v * Math.cos(a), vy: v * Math.sin(a), life: 0, rest: 0 };
        s.shots--; s.peak = 0; s.armT = 0.3; s.home = true;
        G.tap('A', 0.9, 90, -1); G.tap('B', 0.3, 60, 1);
      }
      if (pull < 0.04) { s.peak = 0; s.home = false; }
      s.armT = Math.max(0, (s.armT || 0) - dt);
      const n = Math.ceil(dt / 0.002), h = dt / n;
      for (let it = 0; it < n; it++) {
        const st = s.stone;
        if (st) {
          st.life += h; st.vy -= g0 * h; st.x += st.vx * h; st.y += st.vy * h;
          if (st.y < SR) { st.y = SR; if (st.vy < -2) G.tap('B', clamp(-st.vy / 20, 0.1, 0.4), 50, -1); st.vy = -st.vy * 0.25; st.vx *= 0.7; }
          for (const c of s.crates) if (c.alive) {
            const cx = clamp(st.x, c.x - CR, c.x + CR), cy = clamp(st.y, c.y - CR, c.y + CR), dx = st.x - cx, dy = st.y - cy, d = Math.hypot(dx, dy);
            if (d < SR) {
              const sp = Math.hypot(st.vx, st.vy);
              if (sp > 9) { c.alive = false; st.vx *= 0.6; st.vy *= 0.6; s.score += 10; for (let k = 0; k < 8; k++) s.bits.push({ x: c.x, y: c.y, vx: st.vx * 0.3 + (Math.random() - 0.5) * 8, vy: Math.random() * 6, c: '#a16207', t: 0 }); G.tap('A', 0.5, 70, 1); G.tap('B', 0.5, 70, 1); }
              else { const nx = dx / (d || 1), ny = dy / (d || 1), vn = st.vx * nx + st.vy * ny; if (vn < 0) { st.vx -= 1.3 * vn * nx; st.vy -= 1.3 * vn * ny; G.tap('B', clamp(-vn / 12, 0.1, 0.4), 70, 1); } st.x = cx + nx * SR; st.y = cy + ny * SR; }
            }
          }
          for (const m of s.melons) if (m.alive && Math.hypot(st.x - m.x, st.y - m.y) < SR + MR) burst(s, m, st.vx), st.vx *= 0.75, st.vy *= 0.75;
          if (Math.hypot(st.vx, st.vy) < 0.6 && st.y < SR + 0.05) st.rest += h;
          if (st.rest > 0.6 || st.x > 90 || st.life > 12) s.stone = null;
        }
        // crates and melons fall when nothing holds them up
        const support = (x, y, r) => y - r <= 0.001 ? 0 : s.crates.reduce((top, c) => (c.alive && Math.abs(c.x - x) < CR + r * 0.6 && c.y + CR <= y - r + 0.05 ? Math.max(top, c.y + CR) : top), 0);
        for (const o of s.crates.concat(s.melons)) if (o.alive) {
          const r = o.vy !== undefined && s.melons.includes(o) ? MR : CR, floor = support(o.x, o.y, r);
          if (o.y - r > floor + 0.001) { o.vy -= g0 * h; o.y += o.vy * h; if (o.y - r < floor) { const hit = -o.vy; o.y = floor + r; o.vy = 0; if (r === MR && hit > 4.5) burst(s, o, 0); else if (hit > 2) G.tap('B', clamp(hit / 15, 0.1, 0.35), 60, -1); } }
        }
      }
      for (const b of s.bits) { b.t += dt; b.vy -= g0 * dt; b.x += b.vx * dt; b.y = Math.max(0, b.y + b.vy * dt); }
      s.bits = s.bits.filter(b => b.t < 2.5);
      if (s.melons.every(m => !m.alive) && !s.stone && s.run === 'aim') { s.run = 'clear'; s.clearT = 2; s.score += 50 * s.shots; }
      if (s.run === 'clear') { s.clearT -= dt; if (s.clearT <= 0) { Object.assign(s, level(s.lvl + 1)); s.lvl++; s.shots = 3; s.run = 'aim'; } }
      if (s.run === 'aim' && s.shots === 0 && !s.stone && s.melons.some(m => m.alive)) s.run = 'over';
      function burst(S, m, vx) {
        m.alive = false; S.score += 100; S.msg = '+100'; S.msgT = 1;
        for (let k = 0; k < 14; k++) S.bits.push({ x: m.x, y: m.y, vx: vx * 0.2 + (Math.random() - 0.5) * 7, vy: Math.random() * 7, c: k % 3 ? '#ef4444' : '#16a34a', t: 0 });
        G.buzz('B', 0.12, 60, 120);
      }
    },
    draw(g, r, s, io) {
      const P = io.P, W = r.w - 16, H = r.h - 80, L = r.x + 8, top = r.y + 6, sc = W / 64, gy = top + H - 30;
      const X = x => L + 10 + x * sc, Y = y => gy - y * sc;
      g.save(); G.panel(g, L, top, W, H, 10); g.clip();
      const sky = g.createLinearGradient(0, top, 0, gy); sky.addColorStop(0, '#7dd3fc'); sky.addColorStop(1, '#e0f2fe');
      g.fillStyle = sky; g.fillRect(L, top, W, H);
      g.fillStyle = '#65a30d'; g.fillRect(L, gy, W, top + H - gy); g.fillStyle = '#4d7c0f'; g.fillRect(L, gy, W, 4);
      // catapult: base, and the arm wound back with the pull
      const pull = s.pull || 0, armA = s.armT > 0 ? d2r(100) - d2r(60) * (s.armT / 0.3) : d2r(100) - d2r(80) * pull;
      g.fillStyle = '#78350f'; g.fillRect(X(0.6), Y(0.6), 3 * sc, 0.6 * sc);
      g.beginPath(); g.moveTo(X(1), Y(0.6)); g.lineTo(X(2), Y(1.9)); g.lineTo(X(3), Y(0.6)); g.strokeStyle = '#78350f'; g.lineWidth = 5; g.stroke();
      const px = X(2), py = Y(1.9), ax = px + Math.cos(Math.PI - armA) * 2.4 * sc, ay = py - Math.sin(Math.PI - armA) * 2.4 * sc;
      g.strokeStyle = '#92400e'; g.lineWidth = 6; g.beginPath(); g.moveTo(px - (ax - px) * 0.3, py - (ay - py) * 0.3); g.lineTo(ax, ay); g.stroke();
      if (!s.stone && s.shots > 0 && !(s.armT > 0)) { g.fillStyle = '#57534e'; g.beginPath(); g.arc(ax, ay - SR * sc, SR * sc + 1, 0, TAU); g.fill(); }
      // aim guide: the first stretch of the flight
      if (P.guide && !s.stone && s.shots > 0 && pull > 0.05) {
        const v = VMAX * Math.min(1, pull), a = d2r(s.ang);
        g.fillStyle = 'rgba(30,41,59,.55)';
        for (let t = 0.1; t < 0.55; t += 0.07) { const x = X0 + v * Math.cos(a) * t, y = Y0 + v * Math.sin(a) * t - g0 * t * t / 2; g.beginPath(); g.arc(X(x), Y(y), 2.5, 0, TAU); g.fill(); }
      }
      for (const c of s.crates) if (c.alive) {
        g.fillStyle = '#ca8a04'; g.fillRect(X(c.x - CR), Y(c.y + CR), 2 * CR * sc, 2 * CR * sc);
        g.strokeStyle = '#713f12'; g.lineWidth = 2; g.strokeRect(X(c.x - CR), Y(c.y + CR), 2 * CR * sc, 2 * CR * sc);
        g.beginPath(); g.moveTo(X(c.x - CR), Y(c.y + CR)); g.lineTo(X(c.x + CR), Y(c.y - CR)); g.stroke();
      }
      for (const m of s.melons) if (m.alive) {
        g.fillStyle = '#15803d'; g.beginPath(); g.arc(X(m.x), Y(m.y), MR * sc, 0, TAU); g.fill();
        g.strokeStyle = '#86efac'; g.lineWidth = 1.5; for (const k of [-0.5, 0, 0.5]) { g.beginPath(); g.ellipse(X(m.x) + k * MR * sc, Y(m.y), MR * sc * 0.25, MR * sc * 0.95, 0, 0, TAU); g.stroke(); }
      }
      for (const b of s.bits) { g.fillStyle = b.c; g.fillRect(X(b.x) - 2, Y(b.y) - 2, 4, 4); }
      if (s.stone) { g.fillStyle = '#57534e'; g.beginPath(); g.arc(X(s.stone.x), Y(s.stone.y), SR * sc + 1, 0, TAU); g.fill(); }
      g.restore();
      text(g, `Level ${s.lvl}`, L + 16, top + 20, 15, '#0f172a', 'left', 800);
      text(g, `Score ${s.score}`, L + 16, top + 40, 14, '#0f172a', 'left', 800);
      text(g, `Stones ${'● '.repeat(s.shots)}`, L + 16, top + 60, 13, '#334155', 'left', 700);
      text(g, `Angle ${s.ang.toFixed(0)}°   Wind ${(Math.min(1, pull) * 100).toFixed(0)}%`, L + W - 16, top + 20, 13, '#0f172a', 'right', 800);
      if (s.msgT > 0) text(g, s.msg, L + W / 2, top + 30, 22, '#dc2626', 'center', 800);
      if (s.run === 'clear') G.banner(g, r, `Level ${s.lvl} cleared!`, 'Next level coming…', COL.green);
      if (s.run === 'over') G.banner(g, r, `Out of stones: ${s.score} points`, 'New game to start again', COL.amber);
    },
    feel(s, io) {
      const P = io.P, span = d2r(P.span), k = 1.4 * P.spring / 100 / span;   // cap per rad: P.spring/100 x 1.4 x cap at full wind
      const A = { k, x0: 0, lo: -d2r(4), hi: span * 1.05, wk: 0.8, c: 0.04 };
      const lim = d2r(40 / P.aim);
      const B = { k: 0.8 * P.aimk / 100, x0: 0, lo: -lim, hi: lim, wk: 0.8, c: 0.06 };
      return [A, B];
    },
  });
})();
