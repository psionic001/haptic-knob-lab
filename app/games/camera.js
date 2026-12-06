'use strict';
// Camera Wheels (5 Dec, psionic001: "Camera wheels, one does left right, the other does up down, we use them to follow a
// target. (one day we will build a pro set of actual camera wheels ... for DJI gimbals with CAN communication)").
// Knob A pans, knob B tilts, like a geared camera head's two wheels. Feel: the fluid drag of a geared head (heavier
// = smoother, harder to start), a little flywheel inertia, and hard stops at the tilt limits.
(() => {
  const G = window.HKG; if (!G) return;
  const { TAU, d2r, r2d, clamp, COL, text } = G;
  const ROUND = 60;
  // 6 Dec v0.6.2 (psionic001: target options 3-D UFO, 3-D aircraft, bird flapping). Each target is a small 3-D model
  // (flat-shaded polygons, sorted back to front) turned to its direction of flight: it banks into turns, pitches
  // as it climbs, and sometimes heads towards or away from the camera, so you see it from every side.
  const V = (x, y, z) => [x, y, z];
  const quad = (col, ...p) => ({ col, p });
  function planeModel() {
    const f = [], body = '#e5e7eb', dark = '#9ca3af';
    const ring = x => [[x, 0.32, 0], [x, 0, 0.32], [x, -0.3, 0], [x, 0, -0.32]];
    const st = [ring(1.9).map(p => p.map(c => c * 0.25)).map(p => [1.9 + 0.35, p[1], p[2]]), ring(1.2), ring(-1.2), ring(-2.1).map(p => [-2.1, p[1] * 0.5 + 0.12, p[2] * 0.5])];
    for (let k = 0; k < 3; k++) for (let i = 0; i < 4; i++) f.push(quad(i === 0 ? '#f8fafc' : body, st[k][i], st[k][(i + 1) % 4], st[k + 1][(i + 1) % 4], st[k + 1][i]));
    f.push(quad('#1e3a8a', V(1.55, 0.2, 0.18), V(1.25, 0.31, 0.12), V(1.25, 0.31, -0.12), V(1.55, 0.2, -0.18)));  // cockpit glass
    f.push(quad(body, V(0.55, -0.05, 0), V(-0.15, -0.05, 0), V(-0.55, 0.02, 2.4), V(-0.2, 0.02, 2.4)));       // wings
    f.push(quad(body, V(0.55, -0.05, 0), V(-0.15, -0.05, 0), V(-0.55, 0.02, -2.4), V(-0.2, 0.02, -2.4)));
    f.push(quad('#ef4444', V(-0.2, 0.02, 2.4), V(-0.55, 0.02, 2.4), V(-0.55, 0.06, 2.45), V(-0.2, 0.06, 2.45)));
    f.push(quad(dark, V(-1.7, 0.12, 0), V(-2.1, 0.12, 0), V(-2.25, 0.14, 0.95), V(-2.0, 0.14, 0.95)));        // tailplane
    f.push(quad(dark, V(-1.7, 0.12, 0), V(-2.1, 0.12, 0), V(-2.25, 0.14, -0.95), V(-2.0, 0.14, -0.95)));
    f.push(quad('#ef4444', V(-1.55, 0.2, 0), V(-2.1, 0.25, 0), V(-2.35, 1.05, 0), V(-2.05, 1.05, 0)));       // fin
    return f;
  }
  function ufoModel(t) {
    const f = [], n = 18, R0 = 2.2, R1 = 0.9;
    for (let i = 0; i < n; i++) {
      const a0 = i / n * TAU, a1 = (i + 1) / n * TAU, c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      f.push(quad(i % 2 ? '#cbd5e1' : '#94a3b8', V(R0 * c0, 0, R0 * s0), V(R0 * c1, 0, R0 * s1), V(R1 * c1, 0.42, R1 * s1), V(R1 * c0, 0.42, R1 * s0)));
      f.push(quad('#475569', V(R0 * c0, 0, R0 * s0), V(R0 * c1, 0, R0 * s1), V(R1 * c1, -0.38, R1 * s1), V(R1 * c0, -0.38, R1 * s0)));
      f.push(quad('#67e8f9', V(R1 * 0.85 * c0, 0.42, R1 * 0.85 * s0), V(R1 * 0.85 * c1, 0.42, R1 * 0.85 * s1), V(0.3 * c1, 0.9, 0.3 * s1), V(0.3 * c0, 0.9, 0.3 * s0)));
      const lit = ((i + Math.floor(t * 8)) % 6) === 0;                                   // chasing lights round the rim
      if (i % 3 === 0) f.push(quad(lit ? '#fde047' : '#f97316', V(R0 * 1.01 * c0, 0.05, R0 * 1.01 * s0), V(R0 * 1.01 * c1, 0.05, R0 * 1.01 * s1), V(R0 * 1.01 * c1, -0.05, R0 * 1.01 * s1), V(R0 * 1.01 * c0, -0.05, R0 * 1.01 * s0)));
    }
    return f;
  }
  function birdModel(flap) {
    const f = [], b = '#1f2937', w = '#374151', u = Math.sin(flap) * 0.9, tip = Math.sin(flap - 0.6) * 1.2;
    f.push(quad(b, V(0.9, 0.05, 0), V(0.2, 0.18, 0.16), V(-0.7, 0.05, 0), V(0.2, -0.12, 0.16)));
    f.push(quad(b, V(0.9, 0.05, 0), V(0.2, 0.18, -0.16), V(-0.7, 0.05, 0), V(0.2, -0.12, -0.16)));
    f.push(quad('#f59e0b', V(1.15, 0.03, 0), V(0.9, 0.08, 0.04), V(0.9, 0.0, 0), V(0.9, 0.08, -0.04)));     // beak
    for (const sd of [1, -1]) {
      const ex = sd * 1.0, ey = u * 1.0;                                                  // elbow, then the wing tip
      f.push(quad(w, V(0.35, 0.08, sd * 0.12), V(-0.25, 0.08, sd * 0.12), V(-0.3, ey, ex * Math.cos(u * 0.5)), V(0.3, ey, ex * Math.cos(u * 0.5))));
      f.push(quad(b, V(0.3, ey, ex * Math.cos(u * 0.5)), V(-0.3, ey, ex * Math.cos(u * 0.5)), V(-0.55, ey + tip * 0.7, sd * 2.0), V(-0.05, ey + tip * 0.7, sd * 2.05)));
    }
    f.push(quad(w, V(-0.6, 0.05, 0.06), V(-0.6, 0.05, -0.06), V(-1.15, 0.08, -0.32), V(-1.15, 0.08, 0.32)));  // tail
    return f;
  }
  const rot = (p, cy, sy, cp, sp, cb, sb) => {             // bank (x axis), pitch (z axis), then yaw (y axis)
    let [x, y, z] = p; let t = y * cb - z * sb; z = y * sb + z * cb; y = t;
    t = x * cp - y * sp; y = x * sp + y * cp; x = t;
    return [x * cy - z * sy, y, x * sy + z * cy];
  };
  function drawModel(g, faces, x0, y0, sc, yaw, pitch, bank) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cb = Math.cos(bank), sb = Math.sin(bank);
    const cv = Math.cos(0.28), sv = Math.sin(0.28);              // we look up at it a little: a glimpse of the underside
    const out = faces.map(f => { const q = f.p.map(p => { const r = rot(p, cy, sy, cp, sp, cb, sb); return [r[0], r[1] * cv - r[2] * sv, r[1] * sv + r[2] * cv]; }); return { f, q, z: q.reduce((a, p) => a + p[2], 0) / q.length }; });
    out.sort((a, b) => b.z - a.z);
    for (const { f, q } of out) {
      const a = q[0], b = q[1], c = q[2], ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const nl = Math.hypot(nx, ny, nz) || 1;
      const lit = 0.45 + 0.55 * Math.abs((nx * -0.4 + ny * 0.8 + nz * -0.45) / nl);
      g.fillStyle = shade(f.col, lit); g.beginPath();
      q.forEach((p, i) => (i ? g.lineTo(x0 + p[0] * sc, y0 - p[1] * sc) : g.moveTo(x0 + p[0] * sc, y0 - p[1] * sc)));
      g.closePath(); g.fill();
    }
  }
  const shade = (hex, k) => { const n = parseInt(hex.slice(1), 16); return `rgb(${Math.min(255, ((n >> 16) & 255) * k) | 0},${Math.min(255, ((n >> 8) & 255) * k) | 0},${Math.min(255, (n & 255) * k) | 0})`; };
  G.register({
    idx: 2, name: 'Camera Wheels', sub: 'Pan and tilt to follow a target', knobs: ['pan (left / right)', 'tilt (up / down)'],
    icon: '<rect x="3" y="7" width="12" height="9" rx="1.5"/><path d="M15 10l5-2.5v8L15 13"/><circle cx="7" cy="20" r="2"/><circle cx="13" cy="20" r="2"/>',
    desc: 'Geared camera wheels. Knob A pans the camera left and right, knob B tilts it up and down. Keep the target (an aircraft, a UFO or a bird) inside the centre box for the whole minute: the score is how much of the time it was framed. Zoom in for a harder shot. The wheels have the fluid drag of a geared head and stop hard at the tilt limits.',
    params: [
      { k: 'ratio', label: 'Camera turn per wheel turn', min: 10, max: 120, step: 5, def: 45, unit: '°' },
      { k: 'tgt', label: 'Target', type: 'choice', options: [{ v: 0, label: 'Aircraft (3-D)' }, { v: 1, label: 'UFO (3-D)' }, { v: 2, label: 'Bird (flapping)' }], def: 0 },
      { k: 'zoom', label: 'Zoom (field of view)', min: 8, max: 60, step: 1, def: 30, unit: '°' },
      { k: 'speed', label: 'Target speed', min: 10, max: 100, step: 1, def: 40, unit: '%' },
      { k: 'drag', label: 'Fluid drag', min: 0, max: 100, step: 1, def: 45, unit: '%' },
      { k: 'box', label: 'Centre box size', min: 10, max: 60, step: 1, def: 30, unit: '%' }],
    create(P, io) {
      const R = G.rng((Math.random() * 1e9) | 0), ph = [0, 0, 0, 0, 0, 0].map(() => R() * TAU);
      return { t: 0, ph, on: 0, run: 'go', a0: io.a, b0: io.b, tt: 0, lockT: 0, pan: 0, tilt: 10 };
    },
    step(s, dt, io) {
      const P = io.P;
      if (s.run !== 'go') return;
      s.t += dt; s.tt += dt * (0.25 + 1.5 * P.speed / 100);
      const ph = s.ph, u = s.tt;
      s.tx = 70 * Math.sin(0.11 * u + ph[0]) + 30 * Math.sin(0.27 * u + ph[1]) + 9 * Math.sin(0.83 * u + ph[2]);
      s.ty = 22 + 12 * Math.sin(0.19 * u + ph[3]) + 6 * Math.sin(0.47 * u + ph[4]) + 2 * Math.sin(1.3 * u + ph[5]);
      s.tvx = Math.cos(0.11 * u + ph[0]) * 7.7 + Math.cos(0.27 * u + ph[1]) * 8.1;
      s.tvy = Math.cos(0.19 * u + ph[3]) * 2.3 + Math.cos(0.47 * u + ph[4]) * 2.8 + Math.cos(1.3 * u + ph[5]) * 2.6;
      s.tvz = 6 * Math.sin(0.07 * u + ph[2]);                                   // towards / away from the camera
      const yaw = Math.atan2(s.tvz, s.tvx), dyaw = (((yaw - (s.yaw || 0)) + 3 * Math.PI) % TAU) - Math.PI;
      s.yaw = (s.yaw || 0) + dyaw * clamp(dt * 3, 0, 1);
      s.bank = clamp(-dyaw * 4, -0.7, 0.7) * 0.3 + (s.bank || 0) * 0.7;
      s.flap = (s.flap || 0) + dt * (s.tvy > -1 ? 11 : 3);
      s.pan = r2d(io.a - s.a0) * P.ratio / 360;
      s.tilt = clamp(10 + r2d(io.b - s.b0) * P.ratio / 360, -10, 60);
      const fov = P.zoom, box = fov * P.box / 100 / 2;
      let dx = ((s.tx - s.pan + 540) % 360) - 180, dy = s.ty - s.tilt;
      s.dx = dx; s.dy = dy;
      const inBox = Math.abs(dx) < box && Math.abs(dy) < box * 0.6;
      if (inBox) { s.on += dt; s.lockT += dt; } else s.lockT = 0;
      if (s.t >= ROUND) { s.run = 'done'; G.tap('A', 0.5, 60, 1); G.tap('B', 0.5, 60, 1); }
    },
    draw(g, r, s, io) {
      const P = io.P, H = r.h - 80, top = r.y + 8, W = r.w - 20, L = r.x + 10;
      const fov = P.zoom, fovV = fov * H / W, sx = W / fov;
      const X = az => L + W / 2 + ((((az - s.pan + 540) % 360) - 180) * sx), Y = el => top + H / 2 - (el - s.tilt) * sx;
      g.save(); G.panel(g, L, top, W, H, 10); g.clip();
      const sky = g.createLinearGradient(0, Y(60), 0, Y(0)); sky.addColorStop(0, '#0c2a5c'); sky.addColorStop(1, '#7fb3e6');
      g.fillStyle = sky; g.fillRect(L, top, W, H);
      // clouds (fixed in the world)
      g.fillStyle = 'rgba(255,255,255,.55)';
      for (let i = 0; i < 26; i++) { const az = i * 37 % 360, el = 14 + (i * 23 % 40); const x = X(az), y = Y(el); if (x > L - 200 && x < L + W + 200) { g.beginPath(); g.ellipse(x, y, 7 * sx, 1.6 * sx, 0, 0, TAU); g.fill(); } }
      // hills: two layers
      for (const [col, amp, base, k] of [['#3b5a3a', 4, 3, 1], ['#24402b', 2.5, 0.5, 2.3]]) {
        g.fillStyle = col; g.beginPath(); g.moveTo(L, top + H);
        for (let x = L; x <= L + W + 4; x += 4) { const az = s.pan + (x - L - W / 2) / sx; const el = base + amp * (Math.sin(d2r(az) * 3 * k) + 0.5 * Math.sin(d2r(az) * 7.3 * k + 1)); g.lineTo(x, Y(el)); }
        g.lineTo(L + W, top + H); g.closePath(); g.fill();
      }
      // the target: a little 3-D model turned to where it is flying
      const tx = X(s.tx), ty = Y(s.ty), sz = Math.max(3, 1.0 * sx), T = P.tgt | 0;
      const model = T === 1 ? ufoModel(s.t) : T === 2 ? birdModel(s.flap || 0) : planeModel();
      const pitch = T === 1 ? 0.12 * Math.sin(s.t * 1.7) : clamp((s.tvy || 0) * 0.06, -0.4, 0.4);
      const bank = T === 1 ? 0.15 * Math.sin(s.t * 1.1) : -(s.bank || 0);
      if (T === 1) { g.fillStyle = 'rgba(103,232,249,.18)'; g.beginPath(); g.ellipse(tx, ty + sz * 0.4, sz * 2.8, sz * 0.9, 0, 0, TAU); g.fill(); }
      drawModel(g, model, tx, ty, sz * (T === 2 ? 0.7 : 1), T === 1 ? s.t * 0.8 : s.yaw || 0, pitch, bank);
      g.restore();
      g.restore();
      // camera overlay: rule of thirds, centre box, REC, readouts
      g.strokeStyle = 'rgba(255,255,255,.25)'; g.lineWidth = 1;
      for (const f of [1 / 3, 2 / 3]) { g.beginPath(); g.moveTo(L + W * f, top); g.lineTo(L + W * f, top + H); g.moveTo(L, top + H * f); g.lineTo(L + W, top + H * f); g.stroke(); }
      const bw = fov * P.box / 100 * sx, bh = bw * 0.6, inBox = s.lockT > 0;
      g.strokeStyle = inBox ? COL.green : '#fde047'; g.lineWidth = 2;
      const bx = L + W / 2 - bw / 2, by = top + H / 2 - bh / 2, c = 14;
      for (const [x, y, sx1, sy1] of [[bx, by, 1, 1], [bx + bw, by, -1, 1], [bx, by + bh, 1, -1], [bx + bw, by + bh, -1, -1]]) {
        g.beginPath(); g.moveTo(x + sx1 * c, y); g.lineTo(x, y); g.lineTo(x, y + sy1 * c); g.stroke();
      }
      g.beginPath(); g.moveTo(L + W / 2 - 8, top + H / 2); g.lineTo(L + W / 2 + 8, top + H / 2); g.moveTo(L + W / 2, top + H / 2 - 8); g.lineTo(L + W / 2, top + H / 2 + 8); g.stroke();
      if (s.run === 'go' && (s.t % 1) < 0.6) { g.fillStyle = '#ef4444'; g.beginPath(); g.arc(L + 22, top + 22, 6, 0, TAU); g.fill(); }
      text(g, 'REC', L + 34, top + 22, 13, '#fff', 'left', 800);
      text(g, `00:${String(Math.max(0, ROUND - s.t) | 0).padStart(2, '0')}`, L + W - 18, top + 22, 15, '#fff', 'right', 800);
      text(g, `PAN ${(((s.pan % 360) + 540) % 360 - 180).toFixed(1)}°   TILT ${s.tilt.toFixed(1)}°   FOV ${fov}°`, L + 18, top + H - 16, 12, '#e6ecf8', 'left', 700);
      const pct = s.t > 0 ? 100 * s.on / s.t : 0;
      text(g, `Framed ${pct.toFixed(0)}%`, L + W - 18, top + H - 16, 14, pct > 70 ? COL.green : pct > 40 ? COL.amber : COL.red, 'right', 800);
      if (Math.abs(s.dx) > fov / 2 || Math.abs(s.dy) > fovV / 2) {                     // off-screen arrow
        const ang = Math.atan2(-s.dy, s.dx), ax = L + W / 2 + Math.cos(ang) * (W / 2 - 30), ay = top + H / 2 + Math.sin(ang) * (H / 2 - 30);
        g.save(); g.translate(ax, ay); g.rotate(ang); g.fillStyle = '#fde047';
        g.beginPath(); g.moveTo(14, 0); g.lineTo(-8, -9); g.lineTo(-8, 9); g.closePath(); g.fill(); g.restore();
      }
      if (s.run === 'done') G.banner(g, r, `Framed ${pct.toFixed(0)}% of the minute`, pct > 80 ? 'Broadcast quality!' : 'New game to try again', pct > 80 ? COL.green : COL.amber);
    },
    feel(s, io) {
      const d = io.P.drag / 100, kr = 360 / io.P.ratio;           // knob turn per camera degree
      const A = { f: 0.02 + 0.05 * d, c: 0.1 + 0.55 * d };
      const B = Object.assign({}, A, { lo: s.b0 + d2r(-20) * kr, hi: s.b0 + d2r(50) * kr, wk: 0.8 });
      return [A, B];
    },
  });
})();
