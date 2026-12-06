'use strict';
// Canyon Jump (6 Dec v0.6.2, psionic001: "Canyon jump, side view, drive a car ramp to ramp across a canyon. One knob is
// the accelerator, the other the brake, feel like pedals/levers. Accelerating = slight nose-up, braking = slight
// nose-down, brake lights. Random headwind/tailwind shown in km/h with an arrow").
// Knob A is the accelerator, knob B the brake: both spring back to rest like pedals (the brake is the firmer one)
// and stop hard at full travel. Build up the right speed on the run-up, fly the gap off the kicker ramp, land on
// the far ramp, then brake to a stop in the green box before the barrier. The wind changes every attempt: a
// headwind needs more speed, a tailwind less. Feel: engine rumble in the accelerator, a tap as the wheels leave
// the lip, a thump on landing, and the brake pulses (ABS) if you stamp on it at speed.
(() => {
  const G = window.HKG; if (!G) return;
  const { TAU, d2r, r2d, clamp, COL, text } = G;
  const g0 = 9.81, RUN = 140, KICK = 16, LIP = 2.4, LAND = 36, LANDH = 2.6, LDROP = 7.2, FAR = LANDH - LDROP, PARK = 70, FLOOR = -55, CARL = 4.2;
  const PED = d2r(60);                                           // pedal travel on the knob
  function course(P) {
    const gap = Math.round(P.gap * (0.85 + 0.3 * Math.random()));
    const wind = P.wind ? Math.round((Math.random() * 2 - 1) * P.wind) : 0;    // km/h, + = tailwind
    const x1 = RUN, x2 = RUN + gap, x3 = x2 + LAND, x4 = x3 + PARK;
    return { gap, wind, x1, x2, x3, x4, zone: [x4 - 14, x4 - 1] };
  }
  // the ground: road, kicker ramp up to the lip, the canyon, the landing ramp down to the road, then the barrier
  function ground(C, x) {
    if (x < C.x1 - KICK) return 0;
    if (x <= C.x1) { const u = (x - (C.x1 - KICK)) / KICK; return LIP * u * u * (0.4 + 0.6 * u) / 1.0; }
    if (x < C.x2) return FLOOR;
    if (x < C.x3) { const u = (x - C.x2) / LAND; return LANDH - LDROP * (2 * u - u * u); }   // ~22° at the top, easing out flat
    return FAR;
  }
  const slope = (C, x) => { let a = x - 0.2, b = x + 0.2; if (x <= C.x1) b = Math.min(b, C.x1); if (x >= C.x2) a = Math.max(a, C.x2); return (ground(C, b) - ground(C, a)) / (b - a); };   // never across a canyon edge
  G.register({
    idx: 14, name: 'Canyon Jump', sub: 'Pedals: go, fly, stop', knobs: ['accelerator pedal', 'brake pedal'],
    icon: '<path d="M2 18h6l3-3M13 15l3 3h6"/><path d="M9 9h5l1.5 2H17v2H8v-2z"/><circle cx="10" cy="13.5" r="1"/><circle cx="15.5" cy="13.5" r="1"/>',
    desc: 'Drive off the kicker ramp and fly the canyon, land on the far ramp, then stop in the green box before the barrier. Knob A is the accelerator and knob B is the brake: both spring back like pedals. Too slow and you drop into the canyon; too fast and you overshoot the landing ramp and slam down hard. The wind changes every attempt (shown in km/h with an arrow): a headwind needs more speed, a tailwind less. The car squats nose-up when you accelerate and dives nose-down under braking, with brake lights.',
    params: [
      { k: 'gap', label: 'Canyon width (about)', min: 12, max: 36, step: 1, def: 26, unit: ' m', restart: true },
      { k: 'wind', label: 'Strongest wind', min: 0, max: 60, step: 5, def: 30, unit: ' km/h', restart: true },
      { k: 'power', label: 'Engine power', min: 30, max: 100, step: 1, def: 65, unit: '%' },
      { k: 'pedal', label: 'Pedal spring', min: 20, max: 100, step: 1, def: 55, unit: '%' },
      { k: 'rumble', label: 'Engine rumble', min: 0, max: 100, step: 1, def: 40, unit: '%' }],
    actions: [{ label: 'New canyon', fn: s => { s.restart = true; } }],
    create(P) {
      const C = course(P || { gap: 26, wind: 30 });
      return { C, x: 8, y: 0, vx: 0, vy: 0, air: false, pitch: 0, run: 'go', t: 0, msg: '', thr: 0, brk: 0, wheel: 0, dust: [], best: null, absT: 0, maxH: 0 };
    },
    step(s, dt, io) {
      const P = io.P, C = s.C;
      if (!(dt > 0)) return;                                              // the first frame can come with dt = 0
      if (s.restart) { Object.assign(s, this.create(P)); return; }
      s.thr = clamp(io.a / PED, 0, 1); s.brk = clamp(io.b / PED, 0, 1);
      for (const d of s.dust) { d.x += d.vx * dt; d.y += d.vy * dt; d.vy -= 3 * dt; d.life -= dt; }
      s.dust = s.dust.filter(d => d.life > 0);
      if (s.run === 'fell') { s.vy -= g0 * dt; s.x += s.vx * dt; s.y = Math.max(FLOOR + 0.6, s.y + s.vy * dt); s.pitch += 1.5 * dt; return; }
      if (s.run !== 'go') { s.vx *= Math.max(0, 1 - 3 * dt); s.x += s.vx * dt; return; }
      s.t += dt;
      const wind = C.wind / 3.6, air = s.vx - wind, drag = 0.0016 * air * Math.abs(air) * 1.0 / 1.0;   // ~0.3 Cd, 2.2 m², 1500 kg
      if (!s.air) {
        const sl = slope(C, s.x), th = Math.atan(sl);
        const amax = 5.2 * P.power / 100;                                  // m/s² at low speed (0-100 km/h in ~6-10 s)
        let a = s.thr * amax * clamp(1 - s.vx / 55, 0, 1) - g0 * Math.sin(th) - drag - 0.12;
        const bk = s.brk * 8.5;                                            // up to ~0.85 g of braking
        if (s.vx > 0.05) a -= bk; else if (a < 0) a = Math.max(a, -s.vx / dt);
        s.vx = Math.max(0, s.vx + a * dt);
        s.x += s.vx * Math.cos(th) * dt; s.y = ground(C, s.x);
        s.wheel += s.vx * dt / 0.33;
        s.pitch += ((th + d2r(3) * s.thr * clamp(1 - s.vx / 40, 0.3, 1) - d2r(4) * s.brk * (s.vx > 0.3 ? 1 : 0)) - s.pitch) * clamp(dt / 0.15, 0, 1);
        s.absOn = s.brk > 0.8 && s.vx > 6;
        // off the lip: launch along the ramp
        if (s.x >= C.x1 && s.x < C.x2) {
          const tl = Math.atan(slope(C, C.x1 - 0.25)), sp = s.vx;                    // the ramp's own angle at the lip
          s.air = true; s.vy = sp * Math.sin(tl); s.vx = sp * Math.cos(tl); s.y = LIP; s.launchV = sp; s.pitch = tl;
          G.tap('A', 0.4, 70, -1); G.tap('B', 0.3, 70, -1);
        }
        // the barrier at the end
        if (s.x >= C.x4 - CARL / 2) {
          s.x = C.x4 - CARL / 2;
          if (s.vx > 2) { s.run = 'crash'; s.msg = `Hit the barrier at ${(s.vx * 3.6).toFixed(0)} km/h`; G.buzz('A', 0.25, 30, 400); G.buzz('B', 0.25, 30, 400); G.tap('B', 1, 50, -1); }
          s.vx = 0;
        }
        if (s.landed && s.vx < 0.05 && s.brk > 0.1 && s.x >= C.zone[0] && s.x <= C.zone[1]) {
          s.run = 'won'; s.msg = `Made it! Stopped ${(C.zone[1] - s.x).toFixed(1)} m from the line`; G.tap('A', 0.6, 60, 1); G.tap('B', 0.6, 60, 1);
        }
        if (s.x > C.x3 && s.vx > 1 && s.brk > 0.15 && Math.random() < s.brk * s.vx * dt * 4) s.dust.push({ x: s.x - 1.4, y: s.y + 0.2, vx: s.vx * 0.3, vy: 0.5 + Math.random(), life: 0.8 });
      } else {
        s.vx -= drag * dt; s.vy -= g0 * dt;
        s.x += s.vx * dt; s.y += s.vy * dt; s.maxH = Math.max(s.maxH, s.y);
        s.pitch += (Math.atan2(s.vy, s.vx) * 0.8 - s.pitch) * clamp(dt / 0.4, 0, 1);
        s.wheel += s.vx * dt / 0.33 * 0.7;
        s.absOn = false;
        const gy = ground(C, s.x);
        if (s.y <= gy) {
          if (s.x < C.x2) { s.run = 'fell'; s.msg = `Too slow: ${(s.launchV * 3.6).toFixed(0)} km/h off the lip`; G.buzz('A', 0.2, 30, 500); G.buzz('B', 0.2, 30, 500); return; }
          const th = Math.atan(slope(C, s.x)), n = -(s.vy * Math.cos(th) - s.vx * Math.sin(th));   // speed into the ground
          s.air = false; s.y = gy; s.vx = Math.max(0, s.vx * Math.cos(th) + s.vy * Math.sin(th));
          G.tap('A', clamp(n / 8, 0.2, 1), 55, -1); G.tap('B', clamp(n / 8, 0.2, 1), 55, -1);
          for (let i = 0; i < 18; i++) s.dust.push({ x: s.x + (Math.random() - 0.5) * 3, y: gy + 0.2, vx: (Math.random() - 0.3) * 6, vy: 1 + Math.random() * 3, life: 1 });
          if (n > (s.x < C.x3 ? 6.5 : 4.5)) { s.run = 'crash'; s.msg = s.x >= C.x3 ? `Overshot the ramp: hard landing (${n.toFixed(1)} m/s down)` : `Landed too hard (${n.toFixed(1)} m/s down)`; G.buzz('A', 0.25, 30, 400); G.buzz('B', 0.25, 30, 400); }
          else { s.landed = true; s.msg = `Landed! Jumped ${(s.x - C.x1).toFixed(0)} m. Now brake into the green box`; s.msgT = 2.5; }
        }
      }
      if (s.x < C.x1 && s.vx > 0) s.speedAtLip = s.vx;
      s.msgT = Math.max(0, (s.msgT || 0) - dt);
    },
    draw(g, r, s, io) {
      const P = io.P, C = s.C, W = r.w - 16, H = r.h - 80, L = r.x + 8, top = r.y + 6;
      const span = s.air || (s.x > C.x1 - 30 && s.x < C.x3 + 10) ? Math.max(70, C.gap + 40) : 60;
      const sc = s.sc = (s.sc || W / 60) + ((W / span) - (s.sc || W / 60)) * 0.05;
      const camX = s.air || (s.x > C.x1 - 30 && s.x < C.x3) ? Math.min(s.x + 10, (C.x1 + C.x2) / 2 + 5) * 0.5 + s.x * 0.5 : s.x + 8;
      const camY = s.run === 'fell' ? Math.max(s.y, FLOOR + 12) : Math.max(FAR, s.y * 0.6);
      const X = x => L + W / 2 + (x - camX) * sc, Y = y => top + H * 0.62 - (y - camY) * sc;
      g.save(); G.panel(g, L, top, W, H, 10); g.clip();
      const sky = g.createLinearGradient(0, top, 0, top + H); sky.addColorStop(0, '#60a5fa'); sky.addColorStop(0.7, '#fde68a'); sky.addColorStop(1, '#fdba74');
      g.fillStyle = sky; g.fillRect(L, top, W, H);
      // distant mesas (slow parallax)
      g.fillStyle = '#c2703d';
      for (let i = -2; i < 10; i++) { const mx = L + ((i * 260 - camX * sc * 0.15) % (W + 520) + W + 520) % (W + 520) - 260, mh = 40 + (i * 37 % 50); g.beginPath(); g.moveTo(mx, Y(0) + 2); g.lineTo(mx + 20, Y(0) - mh); g.lineTo(mx + 120, Y(0) - mh - 6); g.lineTo(mx + 150, Y(0) + 2); g.fill(); }
      // canyon walls with rock strata, and the river far below
      { const bw = g.createLinearGradient(0, Y(-1), 0, Y(FLOOR)); bw.addColorStop(0, '#9a3412'); bw.addColorStop(1, '#431407');   // the shaded far wall inside the canyon
        g.fillStyle = bw; g.fillRect(X(C.x1), Y(-1.5), (C.x2 - C.x1) * sc, (FLOOR + 1.5) * -sc + 2); }
      const rock = (x0, x1) => { g.fillStyle = '#b45309'; g.fillRect(X(x0), Y(0), (x1 - x0) * sc, (0 - FLOOR + 20) * sc);
        for (let k = 1; k < 12; k++) { g.fillStyle = k % 2 ? 'rgba(120,53,15,.35)' : 'rgba(251,191,36,.18)'; g.fillRect(X(x0), Y(-k * 4.5), (x1 - x0) * sc, 2.2 * sc); } };
      rock(C.x1 - 400, C.x1);
      g.fillStyle = '#b45309'; g.beginPath(); g.moveTo(X(C.x2), Y(FLOOR - 20));          // far bank follows the landing ramp
      for (let x = C.x2; x <= C.x3; x += 0.5) g.lineTo(X(x), Y(ground(C, x)));
      g.lineTo(X(C.x4 + 400), Y(FAR)); g.lineTo(X(C.x4 + 400), Y(FLOOR - 20)); g.closePath(); g.fill();
      for (let k = 1; k < 12; k++) { g.fillStyle = k % 2 ? 'rgba(120,53,15,.35)' : 'rgba(251,191,36,.18)'; g.fillRect(X(C.x2), Y(FAR - k * 4.5), (C.x4 + 400 - C.x2) * sc, 2.2 * sc); }
      g.fillStyle = '#7c2d12'; g.fillRect(X(C.x1), Y(FLOOR + 1), (C.x2 - C.x1) * sc, 30 * sc);
      g.fillStyle = '#0ea5e9'; g.fillRect(X(C.x1), Y(FLOOR + 1.2), (C.x2 - C.x1) * sc, 0.8 * sc);
      // road surface, the kicker and landing ramps (steel decks on frames)
      g.fillStyle = '#374151'; g.fillRect(X(C.x1 - 400), Y(0), (400 - KICK) * sc, Math.max(3, 0.5 * sc)); g.fillRect(X(C.x3), Y(FAR), (C.x4 + 400 - C.x3) * sc, Math.max(3, 0.5 * sc));
      g.strokeStyle = '#f8fafc'; g.lineWidth = Math.max(1, 0.12 * sc); g.setLineDash([3 * sc, 4 * sc]);
      g.beginPath(); g.moveTo(X(C.x1 - 400), Y(0) + 1); g.lineTo(X(C.x1 - KICK), Y(0) + 1); g.moveTo(X(C.x3), Y(FAR) + 1); g.lineTo(X(C.x4), Y(FAR) + 1); g.stroke(); g.setLineDash([]);
      for (const [a, b] of [[C.x1 - KICK, C.x1], [C.x2, C.x3]]) {
        g.strokeStyle = '#6b7280'; g.lineWidth = Math.max(1, 0.15 * sc);
        for (let x = a + 1; x < b; x += 2.5) { g.beginPath(); g.moveTo(X(x), Y(ground(C, x))); g.lineTo(X(x), Y(a === C.x2 ? FAR : 0)); g.stroke(); }
        g.strokeStyle = '#facc15'; g.lineWidth = Math.max(3, 0.35 * sc); g.beginPath();
        for (let x = a; x <= b; x += 0.5) g.lineTo(X(x), Y(ground(C, x))); g.stroke();
      }
      // the stopping box, the line and the barrier
      g.fillStyle = 'rgba(34,197,94,.35)'; g.fillRect(X(C.zone[0]), Y(FAR) - 3 * sc, (C.zone[1] - C.zone[0]) * sc, 3 * sc);
      g.fillStyle = '#22c55e'; g.fillRect(X(C.zone[1]), Y(FAR) - 3 * sc, Math.max(2, 0.2 * sc), 3 * sc);
      for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 ? '#f8fafc' : '#dc2626'; g.fillRect(X(C.x4), Y(FAR + 1.2) + i * 0.3 * sc, 0.6 * sc, 0.3 * sc); }
      g.fillStyle = '#9ca3af'; g.fillRect(X(C.x4), Y(FAR + 1.2), 0.15 * sc, 1.2 * sc); g.fillRect(X(C.x4) + 0.45 * sc, Y(FAR + 1.2), 0.15 * sc, 1.2 * sc);
      for (const d of s.dust) { g.fillStyle = `rgba(214,190,160,${clamp(d.life, 0, 1) * 0.7})`; g.beginPath(); g.arc(X(d.x), Y(d.y), Math.max(2, 0.4 * sc), 0, TAU); g.fill(); }
      // the car: a little sports ute, side on, wheels turning, brake lights
      { const cx = X(s.x), cy = Y(s.y), k = sc;
        g.save(); g.translate(cx, cy); g.rotate(-s.pitch);
        g.fillStyle = 'rgba(0,0,0,.25)'; if (!s.air) { g.beginPath(); g.ellipse(0, 0, 2.2 * k, 0.15 * k, 0, 0, TAU); g.fill(); }
        g.fillStyle = '#dc2626'; g.beginPath();
        g.moveTo(-2.1 * k, -0.45 * k); g.lineTo(-2.1 * k, -1.05 * k); g.lineTo(-0.5 * k, -1.1 * k); g.lineTo(-0.1 * k, -1.65 * k);
        g.lineTo(1.0 * k, -1.65 * k); g.lineTo(1.5 * k, -1.1 * k); g.lineTo(2.1 * k, -0.95 * k); g.lineTo(2.15 * k, -0.45 * k); g.closePath(); g.fill();
        g.fillStyle = '#bae6fd'; g.beginPath(); g.moveTo(0.0, -1.15 * k); g.lineTo(0.25 * k, -1.55 * k); g.lineTo(0.95 * k, -1.55 * k); g.lineTo(1.3 * k, -1.12 * k); g.closePath(); g.fill();
        g.fillStyle = '#7f1d1d'; g.fillRect(-2.05 * k, -1.08 * k, 1.5 * k, 0.12 * k);                     // tray rail
        g.fillStyle = '#fef9c3'; g.fillRect(1.95 * k, -0.9 * k, 0.2 * k, 0.16 * k);                       // headlight
        const bl = s.brk > 0.05; g.fillStyle = bl ? '#ff1f1f' : '#7f1d1d'; g.fillRect(-2.15 * k, -0.98 * k, 0.16 * k, 0.24 * k);
        if (bl) { const gl = g.createRadialGradient(-2.2 * k, -0.86 * k, 0, -2.2 * k, -0.86 * k, 1.1 * k); gl.addColorStop(0, 'rgba(255,40,40,.7)'); gl.addColorStop(1, 'rgba(255,40,40,0)'); g.fillStyle = gl; g.beginPath(); g.arc(-2.2 * k, -0.86 * k, 1.1 * k, 0, TAU); g.fill(); }
        for (const wx of [-1.35, 1.3]) {
          g.fillStyle = '#111827'; g.beginPath(); g.arc(wx * k, -0.36 * k, 0.36 * k, 0, TAU); g.fill();
          g.strokeStyle = '#d1d5db'; g.lineWidth = Math.max(1, 0.05 * k);
          for (let i = 0; i < 5; i++) { const a = s.wheel + i * TAU / 5; g.beginPath(); g.moveTo(wx * k, -0.36 * k); g.lineTo(wx * k + Math.cos(a) * 0.22 * k, -0.36 * k + Math.sin(a) * 0.22 * k); g.stroke(); }
        }
        g.restore(); }
      g.restore();
      // HUD: speed, pedals, the wind with an arrow
      text(g, `${(s.vx * 3.6).toFixed(0)} km/h`, L + 16, top + 24, 22, '#0f172a', 'left', 800);
      text(g, `Canyon ${C.gap} m`, L + 16, top + 46, 13, '#0f172a', 'left', 700);
      const w = C.wind, wx = L + W / 2, wy = top + 22;
      text(g, w === 0 ? 'No wind' : `${Math.abs(w)} km/h ${w > 0 ? 'tailwind' : 'headwind'}`, wx, wy, 15, w === 0 ? '#0f172a' : w > 0 ? '#166534' : '#991b1b', 'center', 800);
      if (w !== 0) { const dir = w > 0 ? 1 : -1, len = 18 + Math.abs(w) * 1.2; g.strokeStyle = g.fillStyle = w > 0 ? '#166534' : '#991b1b'; g.lineWidth = 4;
        g.beginPath(); g.moveTo(wx - dir * len / 2, wy + 20); g.lineTo(wx + dir * len / 2, wy + 20); g.stroke();
        g.beginPath(); g.moveTo(wx + dir * (len / 2 + 10), wy + 20); g.lineTo(wx + dir * len / 2, wy + 13); g.lineTo(wx + dir * len / 2, wy + 27); g.fill(); }
      for (const [lab, v, col, i] of [['GO', s.thr, COL.green, 0], ['BRAKE', s.brk, COL.red, 1]]) {
        const bx = L + W - 150, by = top + 14 + i * 18; g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(bx, by, 130, 10);
        g.fillStyle = col; g.fillRect(bx, by, 130 * v, 10); text(g, lab, bx - 6, by + 5, 11, '#0f172a', 'right', 800);
      }
      if (s.absOn) text(g, 'ABS', L + W - 85, top + 60, 13, COL.amber, 'center', 800);
      if (s.msgT > 0 && s.run === 'go') text(g, s.msg, L + W / 2, top + 64, 15, '#0f172a', 'center', 800);
      if (s.run !== 'go') G.banner(g, r, s.msg, 'New game (or New canyon) to jump again', s.run === 'won' ? COL.green : COL.red);
    },
    feel(s, io) {
      const P = io.P, k = 0.15 + 0.45 * P.pedal / 100;
      // pedals: spring back to rest, hard stop at full travel; the brake is firmer, like a real brake pedal
      const A = { k, x0: 0, c: 0.08, lo: -d2r(3), hi: PED + d2r(3), wk: 0.8 };
      const B = { k: Math.min(0.6, k * 1.5), x0: 0, c: 0.1, lo: -d2r(3), hi: PED + d2r(3), wk: 0.8 };
      if (s.run === 'go' && P.rumble > 0) { A.rum = Math.round(clamp(0.15 + 0.6 * s.thr, 0, 1) * P.rumble / 100 * 50) / 50; A.rumHz = Math.round(40 + 60 * s.thr + (s.vx || 0)); }
      if (s.absOn) { B.rum = 0.4; B.rumHz = 15; }
      return [A, B];
    },
  });
})();
