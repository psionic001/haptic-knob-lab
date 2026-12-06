'use strict';
// Moon Lander (5 Dec, psionic001: "Moon lander where one knob adjusts thrust, and the other pitch angle, fuel is running
// out"). Real lunar gravity (1.62 m/s²), a lander that gets lighter as it burns fuel. Knob A is the throttle lever:
// it stays where you leave it (friction), stops at idle and full, and rumbles with the engine; when fuel runs low it
// taps a warning, and with an empty tank the engine goes quiet. Knob B is the attitude: it tilts the lander.
// Land gently on the lit pad: slower than 2.5 m/s down, 1.5 m/s across, tilted less than 10°.
(() => {
  const G = window.HKG; if (!G) return;
  const { TAU, d2r, r2d, clamp, COL, text } = G;
  const gM = 1.62, WW = 900;
  // 6 Dec v0.6.2 (psionic001: "make the moon landscape less polygonal and more realistic. Landing zone should be in a
  // small crater"). The ground is now smooth, multi-scale lunar terrain sampled every 0.5 m: gentle rolling
  // regolith (smooth value noise at four scales), sprinkled with small craters that have bowl floors and raised
  // rims, and the landing pad sits on the flat floor of a small shallow crater with a rim either side.
  function terrain(seed) {
    const R = G.rng(seed), dx = 0.5, n = Math.round(WW / dx);
    const lat = Array.from({ length: 4 }, () => Array.from({ length: 64 }, () => R() * 2 - 1));
    const noise = (x, o) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f), a = lat[o][((i % 64) + 64) % 64], b = lat[o][(((i + 1) % 64) + 64) % 64]; return a + (b - a) * u; };
    const base = x => 70 + 42 * noise(x / 170, 0) + 12 * noise(x / 52, 1) + 3.5 * noise(x / 16, 2) + 0.7 * noise(x / 4.5, 3);
    const pc = 120 + R() * (WW - 240), fw = 14, CR = 30, D = 2.6, RIM = 2.2;     // pad crater: flat floor ±14 m, rim at ±30 m
    const craters = [];
    for (let i = 0; i < 34; i++) {
      const r = 3 + Math.pow(R(), 2.2) * 38, c = R() * WW;
      if (Math.abs(c - pc) < CR + r + 18) continue;
      craters.push({ c, r, d: r * (0.12 + 0.1 * R()), h: r * (0.04 + 0.05 * R()) });
    }
    const sm = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
    const Lv = base(pc), pts = [];
    for (let i = 0; i <= n; i++) {
      const x = i * dx; let y = base(x);
      for (const k of craters) {
        const u = Math.abs(x - k.c) / k.r;
        if (u < 1) y -= k.d * (1 - u * u) * (1 - u * u);
        if (u < 2.2) y += k.h * Math.exp(-Math.pow((u - 1) / 0.32, 2));
      }
      const a = Math.abs(x - pc);
      if (a < CR + 26) {
        const cr = a <= fw ? Lv - D : a <= CR ? Lv - D + (D + RIM) * sm((a - fw) / (CR - fw)) : Lv + RIM * Math.exp(-Math.pow((a - CR) / 9, 2));
        const w = 1 - sm((a - CR) / 26);
        y = y + (cr - y) * w;
      }
      pts.push(y);
    }
    const rocks = [];
    for (let i = 0; i < 160; i++) { const x = R() * WW; if (Math.abs(x - pc) > fw - 1) rocks.push({ x, r: 0.15 + Math.pow(R(), 3) * 1.4, s: R() }); }
    return { pts, dx, pad: [pc - fw + 1, pc + fw - 1], padY: Lv - D, pc, craters, rocks };
  }
  const groundAt = (T, x) => { const i = clamp(Math.floor(x / T.dx), 0, T.pts.length - 2), f = x / T.dx - i; return T.pts[i] + (T.pts[i + 1] - T.pts[i]) * clamp(f, 0, 1); };
  // the three footpads seen side on (±4.1 m and the centre one), 3.92 m below the body's centre, turned with the tilt
  const FEET = [[-4.1, 3.92], [0, 3.92], [4.1, 3.92]];
  const feetGap = s => { const th = d2r(s.ang), c = Math.cos(th), sn = Math.sin(th); let gap = Infinity;
    for (const [lx, ly] of FEET) { const fx = s.x + lx * c - ly * sn, fy = s.y - (lx * sn + ly * c); gap = Math.min(gap, fy - groundAt(s.T, fx)); }
    return gap; };
  G.register({
    idx: 6, name: 'Moon Lander', sub: 'Throttle, attitude, fuel', knobs: ['throttle', 'tilt (attitude)'],
    icon: '<path d="M9 4h6l2 6H7z"/><path d="M7 10l-3 6M17 10l3 6M3 16h3M18 16h3M10 13l-1 4h6l-1-4"/>',
    desc: 'Real moon gravity. Knob A is the throttle lever (it stays where you leave it); knob B tilts the lander to steer. Land on the lit pad: under 2.5 m/s down, under 1.5 m/s sideways and nearly upright. Fuel runs out: the throttle taps a warning when it is low, and goes slack when the tank is empty. The engine rumbles in the throttle knob.',
    params: [
      { k: 'fuel', label: 'Fuel at the start', min: 20, max: 100, step: 1, def: 70, unit: '%', restart: true },
      { k: 'thr', label: 'Knob turn, idle to full', min: 90, max: 330, step: 10, def: 200, unit: '°' },
      { k: 'maxthr', label: 'Engine power (maximum thrust)', min: 50, max: 100, step: 1, def: 50, unit: '%' },
      { k: 'tilt', label: 'Tilt per knob degree', min: 0.25, max: 1, step: 0.05, def: 0.5, unit: '' },
      { k: 'rumble', label: 'Engine rumble', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { k: 'seed', label: 'Landscape number', min: 1, max: 99, step: 1, def: 11, unit: '', restart: true }],
    actions: [{ label: 'New landscape', fn: (s, P) => { P.seed = 1 + Math.floor(Math.random() * 99); s.restart = true; } }],
    create(P, io) {
      const T = terrain(P.seed * 104729);
      const fuel0 = P.fuel;
      const pc = T.pc, dir = pc > WW / 2 ? 1 : -1, x0 = clamp(pc - dir * (150 + 80 * Math.random()), 20, WW - 20);
      return { T, x: x0, y: Math.max(T.padY, groundAt(T, x0)) + 240, vx: dir * 8, vy: 0, ang: 0, fuel: fuel0, fuel0, thr: 0, a0: io ? io.a : 0, run: 'fly', t: 0, msg: '', warnT: 0, flame: 0, debris: [], dust: [] };
    },
    step(s, dt, io) {
      const P = io.P;
      if (s.restart) { Object.assign(s, this.create(P, io)); return; }
      // 6 Dec v0.6.2 (psionic001: "Thrust should always be set to zero at start"): the throttle is measured from where knob A
      // sits when the game starts (new game, new landscape, swap/reverse), so it always starts at 0 % with the engine off
      s.thr = clamp((io.a - (s.a0 || 0)) / d2r(P.thr), 0, 1);
      s.ang = clamp(r2d(io.b) * P.tilt, -90, 90);
      // 6 Dec (psionic001: "Dust should fly"): below ~25 m the exhaust blows the regolith out sideways. No air on the
      // moon, so the grains fly flat and fast, in straight ballistic lines, and only slowly fall back.
      for (const d of s.dust) { d.vy -= gM * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.life -= dt; }
      s.dust = s.dust.filter(d => d.life > 0 && d.y > groundAt(s.T, d.x) - 0.5);
      {
        const gyd = groundAt(s.T, s.x), h = s.y - 4 - gyd, on = s.run === 'fly' && s.fuel > 0 ? s.thr : 0, k = on * clamp(1 - h / 25, 0, 1);
        const n = Math.min(700 - s.dust.length, Math.round(k * 1400 * dt + (Math.random() < (k * 1400 * dt) % 1 ? 1 : 0)));
        const hx = s.x + Math.tan(d2r(s.ang)) * Math.max(0, h);     // where the plume meets the ground
        for (let i = 0; i < n; i++) {
          const side = Math.random() < 0.5 ? -1 : 1, sp = (15 + 45 * Math.random()) * (0.4 + 0.6 * k);
          s.dust.push({ x: hx + side * Math.random() * 2, y: groundAt(s.T, hx) + 0.1, vx: side * sp + s.vx, vy: 0.3 + 2.5 * Math.random() * k, life: 0.8 + 1.4 * Math.random(), l0: 2.2 });
        }
      }
      if (s.run !== 'fly') { for (const d of s.debris) { d.vy -= gM * dt; d.x += d.vx * dt; d.y = Math.max(groundAt(s.T, d.x), d.y + d.vy * dt); } return; }
      s.t += dt;
      const on = s.fuel > 0 ? s.thr : 0;
      const dry = 2200, m = dry + 4000 * s.fuel / 100, F = 31000 * (P.maxthr / 100) * on;   // N; 50 % (the default) = 15.5 kN, ~2.3 x lunar weight when full; 100 % = twice that
      const a = F / m, th = d2r(s.ang);
      s.vx += a * Math.sin(th) * dt; s.vy += (a * Math.cos(th) - gM) * dt;
      s.x += s.vx * dt; s.y += s.vy * dt;
      if (s.x < 0) { s.x = 0; s.vx = Math.abs(s.vx) * 0.3; } if (s.x > WW) { s.x = WW; s.vx = -Math.abs(s.vx) * 0.3; }
      s.fuel = Math.max(0, s.fuel - on * dt * 3);
      s.flame = on;
      if (s.fuel > 0 && s.fuel < 12) { s.warnT -= dt; if (s.warnT <= 0) { G.tap('A', 0.45, 80, -1); s.warnT = 0.6; } }
      if (s.fuel === 0 && !s.emptied) { s.emptied = true; G.buzz('A', 0.15, 30, 300); }
      const gap = feetGap(s);
      if (gap <= 0) {
        s.y -= gap;
        const onPad = s.x > s.T.pad[0] + 3 && s.x < s.T.pad[1] - 3;
        const ok = onPad && -s.vy < 2.5 && Math.abs(s.vx) < 1.5 && Math.abs(s.ang) < 10;
        if (ok) {
          s.run = 'landed'; s.msg = `Landed! ${(-s.vy).toFixed(1)} m/s, ${Math.round(s.fuel / s.fuel0 * 100)}% fuel left`;
          G.tap('A', clamp(-s.vy / 2.5, 0.3, 0.9), 50, -1); G.tap('B', clamp(-s.vy / 2.5, 0.3, 0.9), 50, -1);
        } else {
          s.run = 'crashed';
          s.msg = !onPad ? 'Crashed: missed the pad' : -s.vy >= 2.5 ? `Crashed: ${(-s.vy).toFixed(1)} m/s down` : Math.abs(s.vx) >= 1.5 ? `Crashed: ${Math.abs(s.vx).toFixed(1)} m/s sideways` : 'Crashed: tipped over';
          G.buzz('A', 0.3, 28, 500); G.buzz('B', 0.3, 28, 500); G.tap('B', 1, 40, 1);
          for (let i = 0; i < 24; i++) s.debris.push({ x: s.x, y: s.y + 2, vx: (Math.random() - 0.5) * 18, vy: Math.random() * 12 });
        }
      }
    },
    draw(g, r, s, io) {
      const W = r.w - 16, H = r.h - 80, L = r.x + 8, top = r.y + 6;
      // camera zooms in near the ground
      const gy = groundAt(s.T, s.x), alt = s.y - gy;
      // 6 Dec v0.6.3 (psionic001: "Keep landing pad and craft always in view from wide shot to full zoom in"): the camera
      // frames a box holding BOTH the lander and the whole pad (plus a little ground), below the HUD. Far away it is a
      // wide shot; as the lander comes down onto the pad the box shrinks and the view zooms in, up to ~28 m of sky.
      const T0 = s.T, bx0 = Math.min(s.x - 8, T0.pad[0] - 10), bx1 = Math.max(s.x + 8, T0.pad[1] + 10);
      const by0 = Math.min(T0.padY, gy) - 5, by1 = Math.max(s.y + 7, T0.padY + 14);
      const HUDT = 100, BOT = 14, uw = W - 60, uh = H - HUDT - BOT;
      const scale = Math.min(uw / (bx1 - bx0), uh / (by1 - by0), H / 28);
      const camX = (bx0 + bx1) / 2;
      const X = x => L + W / 2 + (x - camX) * scale, Y = y => top + H - BOT - (y - by0) * scale;
      g.save(); G.panel(g, L, top, W, H, 10); g.clip();
      g.fillStyle = '#02040c'; g.fillRect(L, top, W, H);
      g.fillStyle = 'rgba(255,255,255,.7)'; const st = G.rng(99); for (let i = 0; i < 90; i++) { const sx = st() * W, sy = st() * H * 0.7; g.fillRect(L + sx, top + sy, 1.3, 1.3); }
      // Earth low in the sky
      { const ex = L + W * 0.8, ey = top + H * 0.16, er = Math.max(9, H * 0.035), eg = g.createRadialGradient(ex - er * 0.4, ey - er * 0.3, er * 0.1, ex, ey, er);
        eg.addColorStop(0, '#dbeafe'); eg.addColorStop(0.5, '#3b82f6'); eg.addColorStop(1, '#1e3a8a'); g.fillStyle = eg; g.beginPath(); g.arc(ex, ey, er, 0, TAU); g.fill();
        g.fillStyle = 'rgba(2,4,12,.85)'; g.beginPath(); g.arc(ex + er * 0.55, ey, er * 0.95, 0, TAU); g.fill(); }
      const T = s.T, x0v = camX - (W / 2 + 4) / scale, x1v = camX + (W / 2 + 4) / scale;
      // distant hills (parallax: they move slower than the ground, so they read as far away)
      for (const [par, lift, col, amp] of [[0.2, 0.14, '#1f232a', 0.8], [0.45, 0.07, '#2e333b', 0.6]]) {
        g.fillStyle = col; g.beginPath(); g.moveTo(L, top + H);
        for (let px = 0; px <= W; px += 4) {
          const wx = (camX * par + (px - W / 2) / scale * 0.6) / 37;
          const hy = Y(gy) - H * lift - amp * H * 0.07 * (Math.sin(wx) * 0.6 + Math.sin(wx * 2.3 + 1.7) * 0.3 + Math.sin(wx * 5.1 + 0.4) * 0.1);
          g.lineTo(L + px, hy);
        }
        g.lineTo(L + W, top + H); g.closePath(); g.fill();
      }
      // the ground: smooth outline from the 0.5 m samples (one point every ~2 px), shaded deeper down
      const i0 = clamp(Math.floor(x0v / T.dx), 0, T.pts.length - 1), i1 = clamp(Math.ceil(x1v / T.dx), 0, T.pts.length - 1);
      const stp = Math.max(1, Math.floor(2 / (scale * T.dx)));
      const gg = g.createLinearGradient(0, Y(gy + 40), 0, Y(gy - 60));
      gg.addColorStop(0, '#a7abb1'); gg.addColorStop(0.45, '#7d828a'); gg.addColorStop(1, '#3f434a');
      g.fillStyle = gg; g.beginPath(); g.moveTo(X(i0 * T.dx), top + H + 2);
      for (let i = i0; i <= i1; i += stp) g.lineTo(X(i * T.dx), Y(T.pts[i]));
      g.lineTo(X(i1 * T.dx), Y(T.pts[i1])); g.lineTo(X(i1 * T.dx), top + H + 2); g.closePath(); g.fill();
      // sunlit surface: the sun is low on the left, so slopes facing left are bright and slopes facing right dim
      g.lineWidth = Math.max(1.5, Math.min(4, 0.35 * scale)); g.lineCap = 'round';
      for (let i = i0; i < i1; i += stp) {
        const j = Math.min(i + stp, i1), sl = (T.pts[j] - T.pts[i]) / ((j - i) * T.dx);
        const lit = clamp(0.62 - sl * 1.6, 0.18, 1), c = Math.round(120 + 115 * lit);
        g.strokeStyle = `rgb(${c},${c},${Math.round(c * 1.02)})`; g.beginPath(); g.moveTo(X(i * T.dx), Y(T.pts[i])); g.lineTo(X(j * T.dx), Y(T.pts[j])); g.stroke();
      }
      // shadow inside each crater bowl on the side away from the sun (soft, fades with depth)
      for (const k of T.craters.concat([{ c: T.pc, r: 30, d: 2.6 }])) {
        if (k.c + k.r < x0v || k.c - k.r > x1v || k.r * scale < 6) continue;
        const sg = g.createLinearGradient(X(k.c - k.r), 0, X(k.c + k.r * 0.2), 0);
        sg.addColorStop(0, 'rgba(10,12,18,.45)'); sg.addColorStop(1, 'rgba(10,12,18,0)');
        g.fillStyle = sg; g.beginPath(); g.moveTo(X(k.c - k.r), Y(groundAt(T, k.c - k.r)));
        for (let x = k.c - k.r; x <= k.c + k.r * 0.2; x += Math.max(T.dx, 2 / scale)) g.lineTo(X(x), Y(groundAt(T, x)));
        for (let x = k.c + k.r * 0.2; x >= k.c - k.r; x -= Math.max(T.dx, 2 / scale)) g.lineTo(X(x), Y(groundAt(T, x) - Math.min(k.d * 0.8, 3)));
        g.closePath(); g.fill();
      }
      // scattered rocks, lit from the left
      for (const k of T.rocks) {
        if (k.x < x0v || k.x > x1v) continue; const pr = k.r * scale; if (pr < 0.8) continue;
        const ry = Y(groundAt(T, k.x)); g.fillStyle = '#5b6068'; g.beginPath(); g.ellipse(X(k.x), ry, pr, pr * 0.6, 0, Math.PI, TAU); g.fill();
        g.fillStyle = '#c3c7cd'; g.beginPath(); g.ellipse(X(k.x) - pr * 0.25, ry - pr * 0.15, pr * 0.55, pr * 0.35, 0, Math.PI, TAU); g.fill();
      }
      // 6 Dec v0.6.3 (psionic001: "the landing pad can not be seen"): a bright pad deck on the crater floor with blinking
      // edge lights, a bobbing green marker above it that stays a readable size at any zoom, and an arrow at the
      // screen edge (with the distance) whenever the pad is out of view
      const blink = (s.t % 1) < 0.55, px0 = X(T.pad[0]), px1 = X(T.pad[1]), py = Y(T.padY), dh = Math.max(4, 0.45 * scale);
      g.fillStyle = '#e5e7eb'; g.fillRect(px0, py - dh, px1 - px0, dh);
      g.fillStyle = '#16a34a'; g.fillRect(px0, py - dh, px1 - px0, Math.max(2, dh * 0.35));
      g.fillStyle = '#111827'; for (let x = T.pad[0] + 2; x < T.pad[1] - 1; x += 4) g.fillRect(X(x), py - dh * 0.6, Math.max(1, 1.6 * scale), dh * 0.5);
      for (const ex of [px0, px1]) {
        const lr = Math.max(3, 0.35 * scale);
        if (blink) { const gl = g.createRadialGradient(ex, py - dh, 0, ex, py - dh, lr * 5); gl.addColorStop(0, 'rgba(74,222,128,.9)'); gl.addColorStop(1, 'rgba(74,222,128,0)'); g.fillStyle = gl; g.beginPath(); g.arc(ex, py - dh, lr * 5, 0, TAU); g.fill(); }
        g.fillStyle = blink ? '#bbf7d0' : '#15803d'; g.beginPath(); g.arc(ex, py - dh, lr, 0, TAU); g.fill();
      }
      const pcx = (px0 + px1) / 2;
      if (s.run === 'fly' && pcx > L - 10 && pcx < L + W + 10) {
        const my = py - dh - 16 - Math.max(0, 22 - (px1 - px0) * 0.2) - 4 * Math.sin(s.t * 4);
        g.fillStyle = '#4ade80'; g.beginPath(); g.moveTo(pcx, my + 12); g.lineTo(pcx - 10, my); g.lineTo(pcx - 4, my); g.lineTo(pcx - 4, my - 10); g.lineTo(pcx + 4, my - 10); g.lineTo(pcx + 4, my); g.lineTo(pcx + 10, my); g.closePath(); g.fill();
        if (px1 - px0 < 60) text(g, 'PAD', pcx, my - 18, 12, '#4ade80', 'center', 800);
      }
      // dust (behind the lander)
      const dz = Math.max(2, 0.22 * scale);
      for (const d of s.dust) { g.fillStyle = `rgba(214,212,204,${clamp(d.life / 1.0, 0, 1) * 0.8})`; g.fillRect(X(d.x) - dz / 2, Y(d.y) - dz / 2, dz, dz * 0.7); }
      // lander: the Apollo Lunar Module, to scale (6 Dec, psionic001: "more like the eagle that landed on the moon").
      // Drawn in metres around the body's centre, 4 m above the footpads: gold-foil descent stage, four legs with
      // footpads (two seen side on, one head on), descent engine bell, and the faceted grey ascent stage on top.
      if (s.run !== 'crashed') {
        g.save(); g.translate(X(s.x), Y(s.y)); g.rotate(d2r(s.ang)); g.scale(scale, scale);
        const lw = 1.6 / scale;
        if (s.flame > 0 && s.run === 'fly') {
          const fl = (1.2 + 5 * s.flame) * (0.85 + 0.3 * Math.random());
          const fg = g.createLinearGradient(0, 2.9, 0, 2.9 + fl); fg.addColorStop(0, 'rgba(255,255,255,.95)'); fg.addColorStop(0.3, 'rgba(190,220,255,.7)'); fg.addColorStop(1, 'rgba(120,160,255,0)');
          g.fillStyle = fg; g.beginPath(); g.moveTo(-0.85, 2.9); g.lineTo(-0.35 - 0.6 * s.flame, 2.9 + fl); g.lineTo(0.35 + 0.6 * s.flame, 2.9 + fl); g.lineTo(0.85, 2.9); g.fill();
        }
        // legs: primary strut, secondary strut, footpad
        g.strokeStyle = '#c9ccd2'; g.lineWidth = Math.max(lw, 0.14);
        for (const sd of [-1, 1]) {
          g.beginPath(); g.moveTo(sd * 2.0, 0.7); g.lineTo(sd * 4.05, 3.85); g.stroke();
          g.beginPath(); g.moveTo(sd * 2.1, 1.9); g.lineTo(sd * 3.4, 2.85); g.stroke();
          g.fillStyle = '#d8dbe0'; g.beginPath(); g.ellipse(sd * 4.1, 3.92, 0.48, 0.12, 0, 0, TAU); g.fill();
        }
        g.beginPath(); g.moveTo(0, 2.0); g.lineTo(0, 3.85); g.stroke();             // front leg, head on
        g.fillStyle = '#d8dbe0'; g.beginPath(); g.ellipse(0, 3.92, 0.48, 0.12, 0, 0, TAU); g.fill();
        // descent engine bell
        g.fillStyle = '#4b5563'; g.beginPath(); g.moveTo(-0.55, 2.05); g.lineTo(-0.88, 2.9); g.lineTo(0.88, 2.9); g.lineTo(0.55, 2.05); g.fill();
        // descent stage: gold and black foil, octagonal box seen side on
        const gold = g.createLinearGradient(-2.1, 0, 2.1, 0);
        gold.addColorStop(0, '#7a5a12'); gold.addColorStop(0.35, '#e8b923'); gold.addColorStop(0.55, '#fde68a'); gold.addColorStop(1, '#8a6414');
        g.fillStyle = gold; g.beginPath(); g.moveTo(-2.1, 0.55); g.lineTo(2.1, 0.55); g.lineTo(2.1, 2.05); g.lineTo(-2.1, 2.05); g.closePath(); g.fill();
        g.fillStyle = 'rgba(20,20,20,.55)'; g.fillRect(-2.1, 0.55, 4.2, 0.22); g.fillRect(-0.7, 0.77, 1.4, 1.28);
        g.strokeStyle = 'rgba(90,60,10,.6)'; g.lineWidth = lw * 0.6;
        for (const x of [-1.4, 1.4]) { g.beginPath(); g.moveTo(x, 0.77); g.lineTo(x, 2.05); g.stroke(); }
        // ascent stage: faceted cabin, black triangular windows, docking hatch, antennas, thruster quads
        g.fillStyle = '#b9bdc4'; g.beginPath();
        g.moveTo(-1.9, 0.55); g.lineTo(-1.9, -0.9); g.lineTo(-1.45, -1.85); g.lineTo(0.2, -2.05); g.lineTo(1.5, -1.6); g.lineTo(1.75, -0.6); g.lineTo(1.75, 0.55); g.closePath(); g.fill();
        g.fillStyle = '#8d929a'; g.beginPath(); g.moveTo(0.2, -2.05); g.lineTo(1.5, -1.6); g.lineTo(1.75, -0.6); g.lineTo(1.75, 0.55); g.lineTo(0.5, 0.55); g.lineTo(0.3, -1.0); g.closePath(); g.fill();
        g.fillStyle = '#7d6a3a'; g.fillRect(-1.9, -0.25, 1.3, 0.8);                    // foil patch on the cabin
        g.fillStyle = '#111827'; g.beginPath(); g.moveTo(-1.85, -0.95); g.lineTo(-1.45, -1.7); g.lineTo(-1.0, -1.0); g.closePath(); g.fill();
        g.fillStyle = '#9ca3af'; g.fillRect(-0.45, -2.45, 0.9, 0.42);                  // docking tunnel
        g.strokeStyle = '#e5e7eb'; g.lineWidth = Math.max(lw, 0.07);
        g.beginPath(); g.moveTo(1.2, -1.7); g.lineTo(1.45, -2.55); g.stroke();          // rendezvous radar
        g.fillStyle = '#e5e7eb'; g.beginPath(); g.arc(1.5, -2.7, 0.32, 0, TAU); g.fill();
        g.beginPath(); g.moveTo(-0.9, -1.95); g.lineTo(-1.2, -2.9); g.stroke();         // VHF antenna
        g.fillStyle = '#6b7280';
        for (const sd of [-1, 1]) { const x = sd > 0 ? 1.95 : -2.1; g.fillRect(x, -0.95, 0.18, 0.5); g.fillRect(x - 0.12, -0.76, 0.42, 0.12); }
        g.restore();
      }
      for (const d of s.debris) { g.fillStyle = '#fb923c'; g.fillRect(X(d.x) - 2, Y(d.y) - 2, 4, 4); }
      g.restore();
      // instruments
      const P = io.P, bad = v => (v ? COL.red : COL.green);
      const vy = -s.vy;
      text(g, `ALT ${alt.toFixed(0)} m`, L + 16, top + 20, 14, '#e6ecf8', 'left', 800);
      text(g, `DOWN ${vy.toFixed(1)} m/s`, L + 16, top + 40, 14, bad(vy >= 2.5), 'left', 800);
      text(g, `ACROSS ${s.vx.toFixed(1)} m/s`, L + 16, top + 60, 14, bad(Math.abs(s.vx) >= 1.5), 'left', 800);
      text(g, `TILT ${s.ang.toFixed(0)}°`, L + 16, top + 80, 14, bad(Math.abs(s.ang) >= 10), 'left', 800);
      const narrow = W < 560, fw = narrow ? 120 : 170, fx = L + W - fw - 16, fy0 = narrow ? 96 : 0;
      g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(fx, top + fy0 + 14, fw, 12);
      g.fillStyle = s.fuel < 12 ? COL.red : COL.amber; g.fillRect(fx, top + fy0 + 14, fw * s.fuel / 100, 12);
      text(g, `FUEL ${s.fuel.toFixed(0)}%`, fx - 8, top + fy0 + 20, 12, '#fff', 'right', 800);
      g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(fx, top + fy0 + 34, fw, 8);
      g.fillStyle = COL.teal; g.fillRect(fx, top + fy0 + 34, fw * s.thr, 8);
      text(g, 'THROTTLE', fx - 8, top + fy0 + 38, 11, '#fff', 'right', 700);
      if (s.fuel === 0 && s.run === 'fly') text(g, 'OUT OF FUEL', L + W / 2, top + 30, 20, COL.red, 'center', 800);
      if (s.run === 'fly' && 9 * scale < 26) {                         // wide shot: corner brackets so the small lander is easy to find
        const cx = X(s.x), cy = Y(s.y), b = 13, c = 5;
        g.strokeStyle = '#7dd3fc'; g.lineWidth = 1.6;
        for (const [sx1, sy1] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { g.beginPath(); g.moveTo(cx + sx1 * b, cy + sy1 * (b - c)); g.lineTo(cx + sx1 * b, cy + sy1 * b); g.lineTo(cx + sx1 * (b - c), cy + sy1 * b); g.stroke(); }
      }
      { const pc = s.T.pc, sx = X(pc);                                   // pad out of view: an arrow at the screen edge
        if (s.run === 'fly' && (sx < L + 6 || sx > L + W - 6)) {
          const right = sx > L + W - 6, ax = right ? L + W - 18 : L + 18, ay = clamp(Y(s.T.padY), top + 110, top + H - 30);
          g.fillStyle = '#4ade80'; g.beginPath(); g.moveTo(ax + (right ? 12 : -12), ay); g.lineTo(ax + (right ? -6 : 6), ay - 10); g.lineTo(ax + (right ? -6 : 6), ay + 10); g.closePath(); g.fill();
          text(g, `PAD ${Math.abs(pc - s.x).toFixed(0)} m`, ax + (right ? -12 : 12), ay - 16, 12, '#4ade80', right ? 'right' : 'left', 800);
        } }
      if (s.run !== 'fly') G.banner(g, r, s.msg, 'New game to fly again', s.run === 'landed' ? COL.green : COL.red);
    },
    feel(s, io) {
      const P = io.P, span = d2r(P.thr), empty = s.fuel <= 0;
      const a0 = s.a0 || 0, A = { lo: a0 - d2r(3), hi: a0 + span + d2r(3), wk: 0.8, f: empty ? 0.02 : 0.12, c: 0.1 };
      if (s.run === 'fly' && !empty && s.thr > 0.02 && P.rumble > 0) { A.rum = Math.round(clamp(0.25 + 0.75 * s.thr, 0, 1) * P.rumble / 100 * 50) / 50; A.rumHz = Math.round(60 + 60 * s.thr); }
      const lim = d2r(90 / P.tilt);
      const B = { lo: -lim, hi: lim, wk: 0.8, f: 0.05, c: 0.12 };
      return [A, B];
    },
  });
})();
