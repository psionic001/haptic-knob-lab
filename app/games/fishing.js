'use strict';
// Fishing Reel (5 Dec, invented demo). Land a fish on a reel with a real drag.
// Knob A is the reel handle: wind clockwise to bring line in. The anti-reverse stops it turning back, and you feel
// the line's pull against your winding. Knob B is the star drag (clicks): the pull at which the spool slips and
// gives line. Set it too light and the fish runs off with all your line; too tight and the line snaps on a run.
// A slack line for too long and the hook falls out. Feel: line pull on the handle, the drag's clicker buzzing as it
// slips, and the fish's head shakes as taps.
(() => {
  const G = window.HKG; if (!G) return;
  const { TAU, d2r, r2d, clamp, COL, text } = G;
  const SPOOL = 200;
  // 6 Dec v0.6.2 (psionic001: "a far better animated fish, a marlin"). Drawn in its own units (1 = nose of the body to the
  // tail fork), head towards +x: a cobalt back fading to a silver belly with pale vertical bars, the long bill, the
  // tall dorsal "sail" at the front, a sickle tail, and a body that swings side to side (seen as a ripple) as it swims.
  function drawMarlin(g, len, t, beat, open) {
    const N = 22, sp = [], sw = (x) => Math.sin(x * 7 - t * beat) * 0.035 * (0.5 - x) * 1.6;    // swimming wave, bigger at the tail
    const hgt = x => { const u = (x + 0.5) / 0.95; return 0.012 + 0.11 * Math.sin(Math.PI * Math.pow(clamp(u, 0, 1), 0.75)); };
    for (let i = 0; i <= N; i++) { const x = -0.5 + 0.95 * i / N; sp.push([x, sw(x)]); }
    g.save(); g.scale(len, len);
    // sickle tail: two thin curved lobes from the tail root
    const [tx, ty] = sp[0];
    g.fillStyle = '#1e3a8a'; g.beginPath(); g.moveTo(tx + 0.04, ty);
    g.quadraticCurveTo(tx - 0.06, ty - 0.08, tx - 0.17, ty - 0.24 + sw(-0.7)); g.quadraticCurveTo(tx - 0.07, ty - 0.08, tx - 0.03, ty);
    g.quadraticCurveTo(tx - 0.07, ty + 0.08, tx - 0.17, ty + 0.24 + sw(-0.7)); g.quadraticCurveTo(tx - 0.06, ty + 0.08, tx + 0.04, ty); g.fill();
    // dorsal sail: tall at the front, falling away along the back
    const top = i => [sp[i][0], sp[i][1] - hgt(sp[i][0])];
    g.fillStyle = 'rgba(30,58,138,.92)'; g.beginPath(); g.moveTo(...top(18));
    g.quadraticCurveTo(sp[17][0], sp[17][1] - 0.34 * (open || 1), sp[14][0], sp[14][1] - 0.26 * (open || 1));
    g.quadraticCurveTo(sp[9][0], sp[9][1] - 0.2, sp[5][0], top(5)[1]); g.lineTo(...top(5)); g.fill();
    g.strokeStyle = 'rgba(147,197,253,.5)'; g.lineWidth = 0.006;
    for (let i = 7; i <= 17; i += 2) { g.beginPath(); g.moveTo(...top(i)); g.lineTo(sp[i][0] + 0.02, sp[i][1] - (0.08 + 0.18 * (i - 5) / 12) * (open || 1)); g.stroke(); }
    // body
    const body = g.createLinearGradient(0, -0.13, 0, 0.13);
    body.addColorStop(0, '#172554'); body.addColorStop(0.38, '#1d4ed8'); body.addColorStop(0.55, '#93c5fd'); body.addColorStop(0.7, '#e2e8f0'); body.addColorStop(1, '#94a3b8');
    g.fillStyle = body; g.beginPath(); g.moveTo(sp[0][0], sp[0][1]);
    for (let i = 0; i <= N; i++) g.lineTo(sp[i][0], sp[i][1] - hgt(sp[i][0]));
    g.lineTo(0.47, sp[N][1] + 0.01);
    for (let i = N; i >= 0; i--) g.lineTo(sp[i][0], sp[i][1] + hgt(sp[i][0]) * 0.95);
    g.closePath(); g.fill();
    g.strokeStyle = 'rgba(191,219,254,.55)'; g.lineWidth = 0.008;                       // pale vertical bars
    for (let i = 4; i <= 17; i += 2) { const [x, y] = sp[i], h = hgt(x); g.beginPath(); g.moveTo(x, y - h * 0.85); g.lineTo(x - 0.006, y + h * 0.2); g.stroke(); }
    // bill, eye, gill line, pectoral and anal fins
    const [hx, hy] = sp[N];
    g.fillStyle = '#1e293b'; g.beginPath(); g.moveTo(hx + 0.02, hy - 0.025); g.lineTo(hx + 0.36, hy - 0.006); g.lineTo(hx + 0.02, hy + 0.008); g.fill();
    g.fillStyle = '#0f172a'; g.beginPath(); g.arc(hx - 0.035, hy - 0.025, 0.014, 0, TAU); g.fill();
    g.fillStyle = '#e2e8f0'; g.beginPath(); g.arc(hx - 0.039, hy - 0.029, 0.004, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(15,23,42,.5)'; g.lineWidth = 0.007; g.beginPath(); g.moveTo(hx - 0.09, sp[N - 2][1] - 0.07); g.quadraticCurveTo(hx - 0.06, hy, hx - 0.09, sp[N - 2][1] + 0.07); g.stroke();
    const [px, py] = sp[N - 4];
    g.fillStyle = '#1e40af'; g.beginPath(); g.moveTo(px, py + 0.03); g.quadraticCurveTo(px - 0.08, py + 0.1 + sw(0.1) * 2, px - 0.17, py + 0.16 + sw(0.1) * 3); g.quadraticCurveTo(px - 0.05, py + 0.07, px - 0.03, py + 0.03); g.fill();
    const [ax, ay] = sp[6];
    g.fillStyle = '#1e3a8a'; g.beginPath(); g.moveTo(ax + 0.06, ay + hgt(ax) * 0.9); g.lineTo(ax - 0.05, ay + hgt(ax) + 0.07); g.lineTo(ax - 0.05, ay + hgt(ax) * 0.7); g.fill();
    g.restore();
  }
  G.register({
    idx: 10, name: 'Fishing Reel', sub: 'Wind, set the drag, don’t snap it', knobs: ['reel handle (wind clockwise)', 'star drag (clicks)'],
    icon: '<circle cx="9" cy="14" r="5"/><circle cx="9" cy="14" r="1.5"/><path d="M14 14h4l2-2M9 9V3l12 6"/>',
    desc: 'A fish is on. Knob A is the reel handle: wind clockwise to bring the line in (the anti-reverse stops it going back). Knob B is the star drag: clockwise is tighter. When the fish pulls harder than the drag, the spool slips and buzzes as it gives line. Too light and the fish strips the spool; too tight and the line snaps when it runs. Let the line go slack too long and the hook falls out. Watch the tension gauge and feel the pull in the handle.',
    params: [
      { k: 'size', label: 'Fish size', min: 10, max: 100, step: 1, def: 45, unit: '%', restart: true },
      { k: 'line', label: 'Line strength', min: 2, max: 15, step: 0.5, def: 6, unit: ' kg' },
      { k: 'pull', label: 'Pull feel', min: 0, max: 100, step: 1, def: 55, unit: '%' },
      { k: 'ratio', label: 'Line in per handle turn', min: 0.3, max: 1.5, step: 0.05, def: 0.7, unit: ' m' }],
    create(P, io) {
      const kg = 1 + 9 * (P.size / 100) * (0.6 + 0.8 * Math.random());   // shown as a marlin (a small one at the low end)
      return { kg, F: 30.5, D: 30, T: 0, stam: 1, surge: 0, surgeT: 2 + Math.random() * 3, slackT: 0, aMax: io.a, aPrev: io.a,
               run: 'fight', t: 0, slip: 0, shakeT: 1, depth: 0.5, msg: '' };
    },
    step(s, dt, io) {
      const P = io.P;
      s.drag = clamp(3 + io.b / TAU * 4, 0.5, 11);                        // kg: starts at 3 kg, 4 kg per turn of the star
      if (s.run !== 'fight') return;
      s.t += dt;
      const turned = Math.max(0, io.a - s.aMax);                          // anti-reverse: only forward winding counts
      s.aMax = Math.max(s.aMax, io.a);
      // forced backwards past 15° the anti-reverse slips (clicks) rather than storing a big push that would fling
      // the handle when let go
      if (io.a < s.aMax - d2r(15)) { s.aMax = io.a + d2r(15); if (!s.slipT || s.t - s.slipT > 0.12) { G.tap('A', 0.2, 85, 1); s.slipT = s.t; } }
      s.surgeT -= dt;
      if (s.surgeT <= 0) { s.surge = s.surge > 0 ? 0 : 0.6 + Math.random() * 0.9; s.surgeT = s.surge > 0 ? 1 + Math.random() * 2.5 : 2 + Math.random() * 4; if (s.surge > 1.05 && !(s.jump >= 0)) s.jump = 0; }
      if (s.jump >= 0) { s.jump += dt; if (s.jump > 1.4) s.jump = -1; }   // a run sometimes ends in a leap out of the water (looks only)
      const Pf = s.kg * (0.25 + 0.55 * s.stam) * (1 + s.surge);           // fish's pull, kg
      const n = Math.ceil(dt / 0.002), h = dt / n, win = turned / n;
      let slip = 0;
      for (let i = 0; i < n; i++) {
        s.D -= win / TAU * P.ratio;
        s.T = Math.max(0, 3 * (s.F - s.D));                               // stretchy line: kg per metre of stretch
        if (s.T > s.drag) { const ds = (s.T - s.drag) / 1.5 * h; s.D += ds; slip += ds; s.T = Math.max(0, 3 * (s.F - s.D)); }
        s.F += (Pf - s.T) / (3 + s.kg) * h * 4;
        s.F = Math.max(s.F, 0.5);
      }
      s.slip = slip / dt;
      s.stam = clamp(s.stam - dt * s.T / (s.kg * 15) + dt * 0.012, 0.05, 1);
      s.depth += ((s.surge > 0 ? 0.8 : 0.4) - s.depth) * dt;
      s.shakeT -= dt;
      if (s.shakeT <= 0) { s.shakeT = 0.8 + Math.random() * 2.2; if (s.T > 0.3) { G.tap('A', clamp(0.25 + 0.05 * s.kg, 0.25, 0.7), 70, -1); s.shook = 0.15; } }
      s.shook = Math.max(0, (s.shook || 0) - dt);
      s.slackT = s.T < 0.15 ? s.slackT + dt : 0;
      if (s.T > P.line) { s.run = 'snap'; s.msg = `SNAP! ${s.T.toFixed(1)} kg on a ${P.line} kg line`; G.tap('A', 1, 95, 1); G.buzz('B', 0.15, 50, 200); }
      else if (s.slackT > 2.5) { s.run = 'lost'; s.msg = 'Slack line: the hook fell out'; }
      else if (s.D > SPOOL) { s.run = 'lost'; s.msg = 'Spooled! The fish took all the line'; G.tap('A', 0.8, 80, -1); }
      else if (s.F < 3) { s.run = 'caught'; s.msg = `Landed a ${s.kg.toFixed(1)} kg fish in ${s.t.toFixed(0)} s`; G.tap('A', 0.7, 60, 1); G.tap('B', 0.7, 60, 1); }
      s.aPrev = io.a;
      s.vF = ((s.vF || 0) * 0.9) + 0.1 * (s.F - (s.Fp === undefined ? s.F : s.Fp)) / dt; s.Fp = s.F;
    },
    draw(g, r, s, io) {
      const P = io.P, W = r.w - 16, H = r.h - 80, L = r.x + 8, top = r.y + 6, wl = top + H * 0.32;
      g.save(); G.panel(g, L, top, W, H, 10); g.clip();
      const sky = g.createLinearGradient(0, top, 0, wl); sky.addColorStop(0, '#fb923c'); sky.addColorStop(1, '#fde68a');
      g.fillStyle = sky; g.fillRect(L, top, W, wl - top);
      const sea = g.createLinearGradient(0, wl, 0, top + H); sea.addColorStop(0, '#0e7490'); sea.addColorStop(1, '#082f49');
      g.fillStyle = sea; g.fillRect(L, wl, W, top + H - wl);
      g.strokeStyle = 'rgba(255,255,255,.25)'; g.lineWidth = 1.5;
      for (let i = 0; i < 6; i++) { g.beginPath(); for (let x = 0; x <= W; x += 10) g.lineTo(L + x, wl + 8 + i * 22 + Math.sin(x / 40 + s.t * 1.5 + i) * 2); g.stroke(); }
      // rod and line
      const bend = clamp(s.T / Math.max(1, P.line), 0, 1.2), rx = L + 40, ry = wl - 10, tipX = rx + 150 - 40 * bend, tipY = wl - 140 + 70 * bend;
      g.strokeStyle = '#1f2937'; g.lineWidth = 5; g.beginPath(); g.moveTo(rx, ry); g.quadraticCurveTo(rx + 110, wl - 120, tipX, tipY); g.stroke();
      const fx = L + 200 + clamp(s.F / 60, 0, 1) * (W - 260); let fy = wl + 30 + s.depth * (H * 0.55);
      const jumping = s.jump >= 0 && s.run === 'fight', ju = jumping ? s.jump / 1.4 : 0;
      if (jumping) fy = wl + 10 - Math.sin(Math.PI * ju) * Math.min((wl - top) * 0.6, 140);
      g.strokeStyle = s.T > P.line * 0.85 ? '#ef4444' : 'rgba(255,255,255,.8)'; g.lineWidth = 1.3; g.beginPath(); g.moveTo(tipX, tipY);
      const sag = clamp(1 - s.T / 2, 0, 1) * 80; g.quadraticCurveTo((tipX + fx) / 2, Math.max(tipY, fy) + sag, fx, fy); g.stroke();
      // the marlin: faces the way it is going (away on a run, towards you while you win line), leaps on big runs
      const face = s.face = (s.face === undefined ? 1 : s.face) + (((s.vF || 0) > 0.3 ? 1 : (s.vF || 0) < -0.3 ? -1 : (s.face || 1)) - (s.face || 1)) * 0.08;
      const shake = (s.shook || 0) > 0 ? Math.sin(s.t * 80) * 0.12 : 0, fl = 70 + s.kg * 9;
      const mx = fx, my = fy, ang = jumping ? -Math.sign(face || 1) * (1.1 - 2.2 * ju) * 0.9 : shake + Math.sin(s.t * 1.3) * 0.05;
      g.save(); g.translate(mx, my); g.rotate(ang); g.scale(face >= 0 ? 1 : -1, 1); g.scale(Math.max(0.25, Math.abs(face)), 1); g.translate(-0.47 * fl, 0);   // the hook is in its mouth
      drawMarlin(g, fl, s.t, 6 + 10 * (s.surge || 0) + 6 * clamp(s.T / 4, 0, 1), 0.7 + 0.3 * clamp(s.surge || 0, 0, 1));
      g.restore();
      if (jumping) {                                         // splash where it left and where it lands
        for (const [u0, x0] of [[0.05, mx - face * 60], [0.95, mx + face * 60]]) {
          const k = 1 - Math.abs(s.jump / 1.4 - u0) / 0.25; if (k <= 0) continue;
          g.fillStyle = `rgba(255,255,255,${0.7 * k})`;
          for (let i = 0; i < 9; i++) { const a = Math.PI * (0.15 + 0.7 * i / 8); g.beginPath(); g.arc(x0 + Math.cos(a) * 30 * (1.2 - k), wl - Math.sin(a) * 30 * (1.2 - k), 3 + 3 * k, 0, TAU); g.fill(); }
        }
      }
      g.restore();
      g.restore();
      // tension gauge and readouts
      const gx = L + W - 250, gy = top + 16, gw = 220;
      g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(gx, gy, gw, 14);
      const tc = s.T > P.line * 0.85 ? COL.red : s.T > s.drag * 0.95 ? COL.amber : COL.green;
      g.fillStyle = tc; g.fillRect(gx, gy, gw * clamp(s.T / (P.line * 1.1), 0, 1), 14);
      g.fillStyle = '#fff'; g.fillRect(gx + gw * clamp(s.drag / (P.line * 1.1), 0, 1) - 1, gy - 4, 3, 22);
      g.fillStyle = '#ef4444'; g.fillRect(gx + gw / 1.1 - 1, gy - 4, 3, 22);
      text(g, `line pull ${s.T.toFixed(1)} kg · drag ${s.drag.toFixed(1)} kg (white) · breaks at ${P.line} kg (red)`, gx + gw, gy + 30, 11, '#0f172a', 'right', 700);
      text(g, `Line out ${s.D.toFixed(0)} m`, L + 16, top + 20, 14, '#0f172a', 'left', 800);
      text(g, `Fish ${s.F.toFixed(0)} m away`, L + 16, top + 40, 13, '#0f172a', 'left', 700);
      g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(L + 16, top + 54, 100, 6); g.fillStyle = '#f97316'; g.fillRect(L + 16, top + 54, 100 * s.stam, 6);
      text(g, 'fish strength', L + 122, top + 57, 10, '#0f172a', 'left', 700);
      if (s.slip > 0.05) text(g, 'zzzZZZ drag slipping', L + W / 2, wl - 20, 14, '#7c2d12', 'center', 800);
      if (s.run !== 'fight') G.banner(g, r, s.msg, 'New game for another fish', s.run === 'caught' ? COL.green : COL.red);
    },
    feel(s, io) {
      const P = io.P, pull = P.pull / 100;
      const A = { lo: s.aMax - d2r(4), wk: 0.8, c: 0.08, f: 0.03 };           // anti-reverse: a few degrees of play
      const B = { det: 20, detA: 0.12, detS: 40, c: 0.05, lo: -TAU * 2.5 / 4 - d2r(8), hi: TAU * 8 / 4 + d2r(8), wk: 0.8 };
      if (s.run === 'fight') {
        A.bias = -Math.round(clamp(Math.min(s.T, s.drag + 0.2) / 8 * 0.6 * pull, 0, 0.45) * 1000) / 1000;
        if (s.slip > 0.05) { A.rum = Math.round(clamp(s.slip / 2, 0.25, 1) * 50) / 50; A.rumHz = Math.round(clamp(60 + s.slip * 40, 60, 180)); }
      } else A.lo = null;
      return [A, B];
    },
  });
})();
