'use strict';
// Road Steer (5 Dec, invented demo). Drive a winding road; the knob is a force-feedback steering wheel.
// Knob A steers. Like a real car's steering it self-centres, and more so the faster you go; when the front tyres
// run out of grip (understeer) it goes light, which is the warning real drivers feel. Running over a kerb taps
// the wheel stripe by stripe; on the grass it rumbles. Knob B is the pedal: clockwise accelerates, anticlockwise
// brakes, and it springs back to neutral. Real-ish car numbers: 2.6 m wheelbase, ~1 g of grip on tarmac.
(() => {
  const G = window.HKG; if (!G) return;
  const { TAU, d2r, r2d, clamp, COL, text } = G;
  const STEP = 5, N = 380, WIDTH = 9, KERB = 1.0, WB = 2.6, g0 = 9.81;
  function road(seed) {
    const R = G.rng(seed), ph = [0, 1, 2, 3].map(() => R() * TAU), fr = [0.011, 0.023, 0.041, 0.007].map(f => f * (0.8 + 0.4 * R()));
    const pts = []; let x = 0, y = 0, h = 0;
    for (let i = 0; i < N; i++) {
      const s = i * STEP, ramp = clamp((s - 60) / 80, 0, 1);
      const k = ramp * (0.012 * Math.sin(fr[0] * s + ph[0]) + 0.01 * Math.sin(fr[1] * s + ph[1]) + 0.007 * Math.sin(fr[2] * s + ph[2]) + 0.006 * Math.sin(fr[3] * s + ph[3]));
      pts.push([x, y, h]); h += k * STEP; x += Math.sin(h) * STEP; y += Math.cos(h) * STEP;
    }
    return pts;
  }
  G.register({
    idx: 12, name: 'Road Steer', sub: 'Force-feedback steering', knobs: ['steering wheel', 'pedal (+ go / − brake)'],
    icon: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2"/><path d="M3.5 10h6M14.5 10h6M12 14v7"/>',
    desc: 'Drive the winding road to the finish as fast as you can. Knob A is the steering wheel: it self-centres harder the faster you go, and goes light when the front tyres lose grip (slow down!). Kerbs tap the wheel stripe by stripe and the grass rumbles and slows you. Knob B is the pedal: turn clockwise to accelerate, anticlockwise to brake. It springs gently back to neutral, with a soft notch and a click as it passes centre, so you always know whether you are on the throttle or the brake.',
    params: [
      { k: 'ratio', label: 'Steering ratio (knob : wheels)', min: 4, max: 20, step: 0.5, def: 10, unit: ':1' },
      { k: 'ffb', label: 'Steering force', min: 0, max: 100, step: 1, def: 55, unit: '%' },
      { k: 'kerb', label: 'Kerb and grass feel', min: 0, max: 100, step: 1, def: 60, unit: '%' },
      { k: 'power', label: 'Engine power', min: 20, max: 100, step: 1, def: 60, unit: '%' },
      { k: 'pspr', label: 'Pedal spring (back to centre)', min: 0, max: 100, step: 1, def: 45, unit: '%' },
      { k: 'pclk', label: 'Pedal centre click', min: 0, max: 100, step: 1, def: 60, unit: '%' },
      { k: 'seed', label: 'Road number', min: 1, max: 99, step: 1, def: 3, unit: '', restart: true }],
    actions: [{ label: 'New road', fn: (s, P) => { P.seed = 1 + Math.floor(Math.random() * 99); s.restart = true; } }],
    create(P) { const pts = road(P.seed * 15485863); return { pts, x: 0, y: 2, h: 0, u: 0, i: 0, t: 0, run: 'go', off: 0, lat: 0, stripe: 0, under: 0, best: null }; },
    step(s, dt, io) {
      const P = io.P;
      if (s.restart) { Object.assign(s, this.create(P)); return; }
      const delta = clamp(io.a / P.ratio, -d2r(32), d2r(32));
      const ped = clamp(io.b / d2r(80), -1, 1);
      s.delta = delta; s.ped = ped;
      // 6 Dec v0.6.3 (psionic001: "slight springiness ... so the user knows when they have passed centre: anticlockwise brake,
      // clockwise accelerate"): a click each time the pedal knob crosses centre (it must go 3 deg past to count again),
      // on top of the light centring spring and a soft notch at centre (see feel)
      { const z = io.b > d2r(3) ? 1 : io.b < -d2r(3) ? -1 : 0;
        if (z && s.pz && z !== s.pz && P.pclk > 0) G.tap('B', 0.6 * P.pclk / 100, 70, z);
        if (z) s.pz = z; }
      if (s.run !== 'go') { s.u = Math.max(0, s.u - 8 * dt); return; }
      if (s.u > 0.5 || ped > 0) s.t += dt;
      // where are we on the road
      const P2 = s.pts; let best = 1e9, bi = s.i;
      for (let j = Math.max(0, s.i - 4); j < Math.min(N - 1, s.i + 30); j++) { const d = (P2[j][0] - s.x) ** 2 + (P2[j][1] - s.y) ** 2; if (d < best) { best = d; bi = j; } }
      s.i = bi;
      const p = P2[bi], lat = (s.x - p[0]) * Math.cos(p[2]) - (s.y - p[1]) * Math.sin(p[2]);
      s.lat = lat;
      const edge = Math.abs(lat) - WIDTH / 2, onKerb = edge > 0 && edge < KERB, grass = edge >= KERB;
      s.surface = grass ? 'grass' : onKerb ? 'kerb' : 'road';
      const mu = grass ? 0.45 : 1.0;
      // longitudinal
      const pw = (P.power / 100) * 7;
      let ax = ped > 0 ? ped * pw * clamp(1 - s.u / 75, 0, 1) : ped * 9;
      ax -= 0.15 + 0.0004 * s.u * s.u + (grass ? 2.5 + 0.08 * s.u : 0);
      s.u = Math.max(0, s.u + ax * dt);
      // lateral: kinematic yaw, limited by grip (understeer)
      let k = Math.tan(delta) / WB;
      const kmax = mu * g0 / Math.max(1, s.u * s.u);
      s.under = Math.abs(k) > kmax ? clamp((Math.abs(k) - kmax) / Math.max(1e-6, Math.abs(k)), 0, 1) : 0;
      k = clamp(k, -kmax, kmax);
      s.h += s.u * k * dt; s.x += Math.sin(s.h) * s.u * dt; s.y += Math.cos(s.h) * s.u * dt;
      s.ay = s.u * s.u * k;
      // kerb stripes: a tap each time a wheel crosses a stripe (every 1.5 m)
      s.dist = (s.dist || 0) + s.u * dt;
      if (onKerb && P.kerb > 0) { const st = Math.floor(s.dist / 1.5); if (st !== s.stripe) { s.stripe = st; G.tap('A', clamp(0.15 + s.u / 60, 0.15, 0.6) * P.kerb / 100, 70, lat > 0 ? -1 : 1); } }
      if (grass) s.off += dt;
      if (bi >= N - 6) { s.run = 'done'; G.tap('A', 0.6, 60, 1); G.tap('B', 0.6, 60, 1); }
    },
    // 6 Dec v0.6.2 (psionic001: the top-down view "doesn't make sense"): a 3-D view from the driver's seat. The road
    // ahead is projected in perspective from the car (eye 1.1 m up), with kerbs, the centre line, grass that
    // streams past, hills on the horizon that swing round as you turn, and the steering wheel turning with knob A.
    draw(g, r, s, io) {
      const W = r.w - 16, H = r.h - 80, L = r.x + 8, top = r.y + 6, cx = L + W / 2, hz = top + H * 0.42, FL = Math.min(W * 0.75, H * 1.5), EYE = 1.1;
      const fh = s.h;
      const fx = Math.sin(fh), fy = Math.cos(fh), rx = Math.cos(fh), ry = -Math.sin(fh);
      const cam = (x, y) => { const dx = x - s.x, dy = y - s.y; return [dx * rx + dy * ry, dx * fx + dy * fy]; };
      const S = ([xr, zf]) => { zf = Math.max(0.3, zf); return [cx + xr / zf * FL, hz + EYE / zf * FL]; };
      g.save(); G.panel(g, L, top, W, H, 10); g.clip();
      const sky = g.createLinearGradient(0, top, 0, hz); sky.addColorStop(0, '#2563eb'); sky.addColorStop(1, '#bfdbfe');
      g.fillStyle = sky; g.fillRect(L, top, W, hz - top + 1);
      // far hills: fixed to the world, so they slide across as the car turns
      for (const [amp, col, ph] of [[0.10, '#6b8f71', 0], [0.06, '#4b7a4f', 2]]) {
        g.fillStyle = col; g.beginPath(); g.moveTo(L, hz + 1);
        for (let px = 0; px <= W; px += 5) { const a = fh + Math.atan2(px - W / 2, FL) + ph; g.lineTo(L + px, hz - H * amp * (0.55 + 0.3 * Math.sin(a * 3) + 0.15 * Math.sin(a * 7 + 1))); }
        g.lineTo(L + W, hz + 1); g.closePath(); g.fill();
      }
      g.fillStyle = '#3f7d3a'; g.fillRect(L, hz, W, top + H - hz);
      const P2 = s.pts, NEAR = 0.8;
      const at = (j, t) => { const a = P2[j], b = P2[Math.min(N - 1, j + 1)]; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; };
      const side = (p, off) => cam(p[0] + Math.cos(p[2]) * off, p[1] - Math.sin(p[2]) * off);
      const quad = (pa, pb, o0, o1, col) => {
        const a = S(side(pa, o0)), b = S(side(pb, o0)), c = S(side(pb, o1)), d = S(side(pa, o1));
        g.fillStyle = col; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.lineTo(...c); g.lineTo(...d); g.closePath(); g.fill();
      };
      // far to near (painter's order), each segment clipped at the near plane
      for (let j = Math.min(N - 2, s.i + 70); j >= Math.max(0, s.i - 3); j--) {
        let pa = P2[j], pb = P2[j + 1];
        const za = cam(pa[0], pa[1])[1], zb = cam(pb[0], pb[1])[1];
        if (za < NEAR && zb < NEAR) continue;
        if (za < NEAR) pa = at(j, (NEAR - za) / (zb - za));
        else if (zb < NEAR) continue;
        quad(pa, pb, -25, 25, j % 2 ? '#3f7d3a' : '#45873f');                          // grass bands stream past
        quad(pa, pb, -WIDTH / 2 - KERB, WIDTH / 2 + KERB, Math.floor(j * STEP / 3) % 2 ? '#dc2626' : '#f1f5f9');
        quad(pa, pb, -WIDTH / 2, WIDTH / 2, j % 2 ? '#3b4250' : '#374151');
        if (j % 2) quad(pa, pb, -0.12, 0.12, '#f8fafc');
        if (j === N - 7) quad(pa, pb, -WIDTH / 2, WIDTH / 2, '#f8fafc');                 // finish line
      }
      // the car's bonnet and dashboard, and the steering wheel turning with the knob
      g.fillStyle = s.under > 0.05 ? '#c2410c' : '#1d4ed8'; g.beginPath(); g.moveTo(L, top + H * 0.86); g.quadraticCurveTo(cx, top + H * 0.74, L + W, top + H * 0.86); g.lineTo(L + W, top + H); g.lineTo(L, top + H); g.closePath(); g.fill();
      g.fillStyle = '#111827'; g.beginPath(); g.moveTo(L, top + H * 0.9); g.quadraticCurveTo(cx, top + H * 0.82, L + W, top + H * 0.9); g.lineTo(L + W, top + H); g.lineTo(L, top + H); g.closePath(); g.fill();
      const wr = Math.min(W * 0.2, H * 0.3), wy = top + H + wr * 0.25;
      g.save(); g.translate(cx, wy); g.rotate(clamp(io.a, -d2r(540), d2r(540)));
      g.strokeStyle = '#1f2937'; g.lineWidth = wr * 0.16; g.beginPath(); g.arc(0, 0, wr, 0, TAU); g.stroke();
      g.strokeStyle = '#374151'; g.lineWidth = wr * 0.1; g.beginPath(); g.arc(0, 0, wr, 0, TAU); g.stroke();
      g.strokeStyle = '#1f2937'; g.lineWidth = wr * 0.12; g.beginPath(); g.moveTo(-wr, 0); g.lineTo(wr, 0); g.moveTo(0, 0); g.lineTo(0, wr); g.stroke();
      g.fillStyle = '#4b5563'; g.beginPath(); g.arc(0, 0, wr * 0.22, 0, TAU); g.fill();
      g.fillStyle = '#f59e0b'; g.fillRect(-wr * 0.05, -wr * 1.08, wr * 0.1, wr * 0.16);           // top-centre marker
      g.restore();
      g.restore();
      text(g, `${(s.u * 3.6).toFixed(0)} km/h`, L + 18, top + 24, 22, '#fff', 'left', 800);
      text(g, `Time ${s.t.toFixed(1)} s · on the grass ${s.off.toFixed(1)} s`, L + 18, top + 48, 12, '#e2e8f0', 'left', 700);
      g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(L + W - 200, top + 16, 180, 8); g.fillStyle = COL.teal; g.fillRect(L + W - 200, top + 16, 180 * s.i / (N - 6), 8);
      const ped = s.ped || 0; text(g, ped > 0.02 ? `GO ${(ped * 100).toFixed(0)}%` : ped < -0.02 ? `BRAKE ${(-ped * 100).toFixed(0)}%` : 'coast', L + W - 20, top + 40, 13, ped < -0.02 ? COL.red : COL.green, 'right', 800);
      if (s.under > 0.05) text(g, 'UNDERSTEER: the wheel goes light. Slow down!', L + W / 2, top + 22, 14, '#fb923c', 'center', 800);
      if (s.run === 'done') G.banner(g, r, `Finished in ${s.t.toFixed(1)} s`, `${s.off.toFixed(1)} s on the grass · New game to drive again`, COL.green);
    },
    feel(s, io) {
      const P = io.P, ff = P.ffb / 100, v = clamp(s.u / 30, 0, 1);
      const lim = d2r(32) * P.ratio;
      // self-aligning torque: stronger with speed, fades as the tyres slide (understeer)
      const A = { k: ff * (0.08 + 0.5 * v) * (1 - 0.75 * (s.under || 0)), x0: 0, c: 0.12 + 0.2 * ff, f: 0.02, lo: -lim, hi: lim, wk: 0.8 };
      if (s.surface === 'grass' && P.kerb > 0 && s.u > 1) { A.rum = Math.round(clamp(0.3 + s.u / 30, 0, 1) * P.kerb / 100 * 50) / 50; A.rumHz = 45; }
      const B = { k: 0.1 + 0.5 * P.pspr / 100, x0: 0, c: 0.08, lo: -d2r(85), hi: d2r(85), wk: 0.8,
                  det: 4, detA: 0.06 * P.pclk / 100 };   // det 4: the only notch inside the +/-85 deg travel is centre
      return [A, B];
    },
  });
})();
