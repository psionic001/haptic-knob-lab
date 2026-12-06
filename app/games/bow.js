'use strict';
// Bow and Arrow (5 Dec, psionic001: "a spring loaded arrow where I have to preload the arrow like drawing a bow, and
// release it onto a small moving target above that moves left right").
// 6 Dec v0.6.2 (psionic001: everything 3-D, target higher on screen, bow string straight at rest, LEFT knob aims up and
// down so the arrow flies an arc, RIGHT knob draws). Now a perspective view from just behind the bow:
// Knob A (left) raises and lowers the bow (light clicks, one per degree). Knob B (right) is the string: turn it
// clockwise to draw. It pulls like a compound bow - heavy in the middle, then it "lets off" near full draw so you
// can hold it - and stops hard at full draw. Let go of the knob and the string snaps it back: that shoots.
// The arrow flies a real arc (gravity): a farther target or a shorter draw needs more elevation. The sight ring
// shows where the arrow is POINTING, not where it will land. The target slides left and right: time the shot.
(() => {
  const G = window.HKG; if (!G) return;
  const { TAU, d2r, r2d, clamp, COL, text } = G;
  const VMAX = 36, g0 = 9.81, BOW = [-0.25, 1.35, 0], CAM = [1.05, 1.75, -4.4], YAW = Math.atan2(-1.05, 24 + 4.4), TGT_Y = 1.45, LEN = 0.78;
  // draw-force profile (0..1 of peak) along the draw (0..1): rises, peaks, then lets off to 35 %
  const F = d => (d <= 0 ? 0 : d < 0.55 ? Math.sin(d / 0.55 * Math.PI / 2) : d < 0.8 ? 1 - 0.65 * (d - 0.55) / 0.25 : 0.35);
  const E = (() => { const t = []; let e = 0; for (let i = 0; i <= 200; i++) { t.push(e); e += F(i / 200) / 200; } return d => t[clamp(Math.round(d * 200), 0, 200)]; })();
  const EMAX = E(1);
  const newRange = P => (P.range ? 15 + Math.round(Math.random() * 20) : 25);
  G.register({
    idx: 4, name: 'Bow and Arrow', sub: 'Aim up, draw, let go', knobs: ['aim up / down', 'draw the bow (let go to shoot)'],
    icon: '<path d="M6 3c7 4 7 14 0 18"/><path d="M6 3v18"/><path d="M4 12h16M17 9l3 3-3 3"/>',
    desc: 'A 3-D archery range. Knob A (left) raises and lowers the bow: the arrow flies an arc, so a farther target needs more elevation. Knob B (right) is the string: turn it clockwise to draw. It gets heavy, then eases off near full draw (like a compound bow) and stops hard at full draw. Let go of the knob and the string snaps back: that shoots. The green sight shows where the arrow points, not where it lands: gravity pulls it down. The target slides left and right, so time the shot. 10 arrows a round.',
    params: [
      { k: 'pull', label: 'Draw weight', min: 10, max: 60, step: 1, def: 32, unit: '%' },
      { k: 'span', label: 'Knob turn for full draw', min: 60, max: 300, step: 10, def: 160, unit: '°' },
      { k: 'aim', label: 'Aim: knob turn per degree up', min: 2, max: 12, step: 0.5, def: 4, unit: '°' },
      { k: 'range', label: 'Target distance', type: 'choice', options: [{ v: 0, label: 'Fixed 25 m' }, { v: 1, label: 'Changes every arrow (15-35 m)' }], def: 1, restart: true },
      { k: 'speed', label: 'Target speed', min: 0, max: 100, step: 1, def: 30, unit: '%' },
      { k: 'size', label: 'Target size', min: 40, max: 160, step: 5, def: 120, unit: ' cm' }],
    create(P) { return { t: 0, arrows: 10, score: 0, flying: [], stuck: [], ground: [], peak: 0, run: 'go', tx: 0, D: newRange(P || {}), msg: '', msgT: 0, shots: [], el: 0, draw: 0 }; },
    step(s, dt, io) {
      const P = io.P, span = d2r(P.span), d = clamp(io.b / span, 0, 1.05);
      s.t += dt;
      s.tx = P.speed > 0 ? Math.sin(s.t * (0.2 + 1.4 * P.speed / 100)) * 5 : 0;
      s.el = clamp(r2d(io.a) / P.aim, -5, 35);
      s.draw = d;
      if (d > s.peak) s.peak = d;
      // release: the string running home fast from a real draw
      if (s.run === 'go' && s.arrows > 0 && !s.home && s.peak > 0.12 && d < s.peak - 0.08 && io.wb < -4) {
        const v = VMAX * Math.sqrt(E(Math.min(1, s.peak)) / EMAX), e = d2r(s.el);
        const nock = nockPos(s, Math.min(1, s.peak));
        s.flying.push({ p: [nock[0], nock[1] + LEN * Math.sin(e), nock[2] + LEN * Math.cos(e)], v: [0, v * Math.sin(e), v * Math.cos(e)], D: s.D });
        s.arrows--; s.peak = 0; s.shotT = 0.3; s.home = true;     // one arrow per release: wait for the string to come home
        G.tap('B', 0.9, 95, -1);
      }
      if (d < 0.04) { s.peak = 0; s.home = false; }
      s.shotT = Math.max(0, (s.shotT || 0) - dt);
      for (const a of s.flying) {
        const z0 = a.p[2];
        a.v[1] -= g0 * dt; a.p[0] += a.v[0] * dt; a.p[1] += a.v[1] * dt; a.p[2] += a.v[2] * dt;
        if (a.p[2] >= a.D) {
          a.done = true;
          const k = (a.D - z0) / (a.p[2] - z0), hy = a.p[1] - (1 - k) * a.v[1] * dt;
          const dx = a.p[0] - s.tx, dy = hy - TGT_Y, rr = Math.hypot(dx, dy), R = P.size / 200;
          if (rr <= R) {
            const ring = Math.min(10, 10 - Math.floor(rr / R * 10)), pts = Math.max(1, ring);
            s.score += pts; s.stuck.push({ dx, dy, dir: [a.v[0], a.v[1], a.v[2]] }); s.msg = pts === 10 ? 'BULLSEYE! 10' : `${pts}`; s.msgT = 1.4;
            G.tap('A', 0.35 + 0.05 * pts, 70, 1);
          } else {
            s.msg = hy < TGT_Y - R ? 'Low: aim higher or draw fuller' : hy > TGT_Y + R ? 'High: aim lower' : dx < 0 ? 'Missed left: wait for it' : 'Missed right: shoot sooner'; s.msgT = 1.6;
            if (hy > 0) s.ground.push({ p: [a.p[0], 0, a.D + 1.5 + Math.random() * 2], dir: a.v.slice() });
          }
          s.shots.push(rr <= R);
          if (P.range && s.arrows > 0) { s.nextD = newRange(P); s.dT = 1.0; }
        } else if (a.p[1] < 0) { a.done = true; s.msg = 'Short: aim higher or draw fuller'; s.msgT = 1.6; s.shots.push(false); s.ground.push({ p: [a.p[0], 0, a.p[2]], dir: a.v.slice() }); if (P.range && s.arrows > 0) { s.nextD = newRange(P); s.dT = 1.0; } }
      }
      s.flying = s.flying.filter(a => !a.done);
      if (s.dT > 0) { s.dT -= dt; if (s.dT <= 0 && s.nextD) { s.D = s.nextD; s.nextD = 0; s.stuck = []; } }
      s.msgT = Math.max(0, s.msgT - dt);
      if (s.arrows === 0 && !s.flying.length && s.run === 'go') { s.run = 'done'; }
    },
    draw(g, r, s, io) {
      const P = io.P, W = r.w - 16, H = r.h - 80, L = r.x + 8, top = r.y + 6, FL = Math.min(W * 1.3, H * 2.2);
      const hz = top + H * 0.38, cx0 = L + W / 2;
      const cy_ = Math.cos(YAW), sy_ = Math.sin(YAW);      // camera over the right shoulder, turned to face down the range
      const prj = (x, y, z) => { const ax = x - CAM[0], az = z - CAM[2], xr = ax * cy_ - az * sy_, dz = Math.max(0.3, ax * sy_ + az * cy_); return [cx0 + xr / dz * FL, hz - (y - CAM[1]) / dz * FL, dz]; };
      const line = (a, b, col, w) => { const p = prj(...a), q = prj(...b); g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke(); };
      g.save(); G.panel(g, L, top, W, H, 10); g.clip();
      // sky, far tree line, grass in perspective
      const sky = g.createLinearGradient(0, top, 0, hz); sky.addColorStop(0, '#1d4e89'); sky.addColorStop(1, '#a9cbe8');
      g.fillStyle = sky; g.fillRect(L, top, W, hz - top + 1);
      g.fillStyle = '#2f4f2a'; g.beginPath(); g.moveTo(L, hz + 1);
      for (let px = 0; px <= W; px += 6) g.lineTo(L + px, hz - 10 - 8 * Math.abs(Math.sin(px * 0.045) + 0.5 * Math.sin(px * 0.13 + 1)));
      g.lineTo(L + W, hz + 1); g.closePath(); g.fill();
      const gr = g.createLinearGradient(0, hz, 0, top + H); gr.addColorStop(0, '#5f8a3e'); gr.addColorStop(1, '#2d5220');
      g.fillStyle = gr; g.fillRect(L, hz, W, top + H - hz);
      g.strokeStyle = 'rgba(255,255,255,.10)'; g.lineWidth = 1;
      for (let z = 5; z <= 40; z += 5) { const a = prj(-30, 0, z), b = prj(30, 0, z); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }
      for (const x of [-6, 6]) line([x, 0, 0], [x, 0, 45], 'rgba(255,255,255,.18)', 1.2);
      // earth bank behind the target, then the target on its stand
      const D = s.D, R = P.size / 200;
      { g.fillStyle = '#4f7432'; g.beginPath();                                          // grassy mound behind the target
        for (let i = 0; i <= 24; i++) { const x = -12 + i, h = 2.4 * Math.exp(-Math.pow(x / 8, 2)) + 0.4, p = prj(x, h, D + 4 + 0.03 * x * x); i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }
        const e = prj(12, 0, D + 2), b0 = prj(-12, 0, D + 2); g.lineTo(e[0], e[1]); g.lineTo(b0[0], b0[1]); g.closePath(); g.fill();
        g.fillStyle = 'rgba(0,0,0,.12)'; g.fill(); }
      const shadowAt = (x, z, rr) => { const p = prj(x, 0, z), q = prj(x + rr, 0, z); g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.ellipse(p[0], p[1], Math.abs(q[0] - p[0]), Math.abs(q[0] - p[0]) * 0.18, 0, 0, TAU); g.fill(); };
      shadowAt(s.tx, D + 0.3, R * 1.1);
      for (const sd of [-1, 1]) line([s.tx + sd * R * 0.7, 0, D + 0.6], [s.tx + sd * R * 0.35, TGT_Y, D + 0.1], '#7c5a2e', Math.max(2, 0.06 * FL / (D + 3.6)));
      line([s.tx, 0, D + 0.9], [s.tx, TGT_Y, D + 0.15], '#6b4a24', Math.max(2, 0.06 * FL / (D + 3.6)));
      const [cx, cy, cz] = prj(s.tx, TGT_Y, D), rp = R / cz * FL;
      g.fillStyle = '#d9c9a3'; g.beginPath(); g.arc(cx, cy, rp * 1.08, 0, TAU); g.fill();       // straw boss edge
      const rings = ['#f8fafc', '#f8fafc', '#111827', '#111827', '#2563eb', '#2563eb', '#dc2626', '#dc2626', '#facc15', '#facc15'];
      for (let i = 0; i < 10; i++) { g.fillStyle = rings[i]; g.beginPath(); g.arc(cx, cy, rp * (1 - i / 10), 0, TAU); g.fill(); g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 0.8; g.stroke(); }
      // arrows stuck in the target (shaft pointing back along the flight), and in the ground
      for (const h of s.stuck.slice(-12)) { const p = [s.tx + h.dx, TGT_Y + h.dy, D], v = h.dir, n = Math.hypot(...v); arrow3(p, v.map(c => -c / n), 0.55, true); }
      for (const h of s.ground.slice(-12)) { const v = h.dir, n = Math.hypot(...v); if (h.p[2] < 45) arrow3(h.p, v.map(c => -c / n), 0.5, true); }
      // arrows in flight, each with a shadow on the grass
      for (const a of s.flying) {
        const n = Math.hypot(...a.v), dir = a.v.map(c => c / n);
        const p = prj(a.p[0], 0, a.p[2]), q = prj(a.p[0], 0, a.p[2] - LEN * dir[2]);
        g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 2; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke();
        arrow3(a.p, dir.map(c => -c), LEN, false);
      }
      // the bow, in 3-D: riser, two limbs bending back with the draw, the string and the nocked arrow
      const el = d2r(s.el || 0), u = [0, Math.cos(el), -Math.sin(el)], f = [0, Math.sin(el), Math.cos(el)];
      const at = (b, k1, v1, k2, v2) => [b[0] + k1 * v1[0] + k2 * v2[0], b[1] + k1 * v1[1] + k2 * v2[1], b[2] + k1 * v1[2] + k2 * v2[2]];
      const dd = Math.min(1, s.draw || 0), bend = 0.16 + 0.08 * dd;
      const tipT = at(BOW, 0.74, u, -bend, f), tipB = at(BOW, -0.74, u, -bend, f);
      for (const [sg, tip] of [[1, tipT], [-1, tipB]]) {
        const a = prj(...at(BOW, sg * 0.16, u, 0, f)), c = prj(...at(BOW, sg * 0.5, u, 0.02 - 0.04 * dd, f)), b = prj(...tip);
        g.strokeStyle = '#3f2a14'; g.lineWidth = Math.max(4, 0.045 * FL / a[2]); g.lineCap = 'round';
        g.beginPath(); g.moveTo(a[0], a[1]); g.quadraticCurveTo(c[0], c[1], b[0], b[1]); g.stroke();
        g.strokeStyle = '#a16207'; g.lineWidth = Math.max(2, 0.025 * FL / a[2]); g.stroke();
      }
      line(at(BOW, 0.17, u, 0, f), at(BOW, -0.17, u, 0, f), '#1f2937', Math.max(6, 0.06 * FL / prj(...BOW)[2]));
      const nk = nockPos(s, dd);
      g.lineCap = 'butt';
      if (dd < 0.01) line(tipT, tipB, '#e5e7eb', 1.5);                                       // at rest: one straight string
      else { line(tipT, nk, '#e5e7eb', 1.5); line(nk, tipB, '#e5e7eb', 1.5); }
      if (s.run === 'go' && s.arrows > 0 && !(s.shotT > 0)) arrow3(at(nk, LEN, f, 0, u), f.map(c => -c), LEN, false, true);
      // sight: where the arrow points (straight line) at the target's distance
      const zA = D, yS = nk[1] + Math.tan(el) * (zA - nk[2]);
      if (Math.abs(el) < d2r(80)) { const [sx, sy] = prj(0, yS, zA); g.strokeStyle = COL.green; g.lineWidth = 2; g.beginPath(); g.arc(sx, sy, 8, 0, TAU); g.stroke(); g.fillStyle = COL.green; g.beginPath(); g.arc(sx, sy, 2, 0, TAU); g.fill(); }
      g.restore();
      // HUD
      text(g, `Score ${s.score}`, L + 16, top + 20, 16, '#fff', 'left', 800);
      text(g, `Arrows ${s.arrows}`, L + 16, top + 42, 13, COL.amber, 'left', 700);
      text(g, `Target ${s.D} m · Aim ${(s.el || 0).toFixed(0)}° up`, L + 16, top + 62, 13, '#e6ecf8', 'left', 700);
      const bw = 160, d = s.draw || 0; g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect(L + W - bw - 16, top + 14, bw, 10);
      g.fillStyle = d > 0.95 ? COL.green : COL.amber; g.fillRect(L + W - bw - 16, top + 14, bw * Math.min(1, d), 10);
      text(g, 'draw', L + W - bw - 22, top + 19, 11, '#fff', 'right', 700);
      if (s.msgT > 0) text(g, s.msg, L + W / 2, top + 30, 20, s.msg.startsWith('BULL') ? '#facc15' : '#fff', 'center', 800);
      if (s.run === 'done') G.banner(g, r, `Round over: ${s.score} points`, `${s.shots.filter(Boolean).length} of 10 on the target · New game to shoot again`, COL.amber);
      // an arrow in 3-D: from point p (the tip) back along dir for len metres; fletching at the back
      function arrow3(p, back, len, stuck, nocked) {
        const tail = [p[0] + back[0] * len, p[1] + back[1] * len, p[2] + back[2] * len];
        const a = prj(...p), b = prj(...tail), w = Math.max(1.2, 0.012 * FL / Math.max(a[2], 0.5));
        g.lineCap = 'round'; g.strokeStyle = '#f3e3b5'; g.lineWidth = w; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
        const f1 = [tail[0] - back[0] * 0.12, tail[1] - back[1] * 0.12, tail[2] - back[2] * 0.12], c = prj(...f1);
        g.strokeStyle = '#ef4444'; g.lineWidth = w * 2.6; g.beginPath(); g.moveTo(c[0], c[1]); g.lineTo(b[0], b[1]); g.stroke();
        if (!stuck) { g.fillStyle = '#9ca3af'; g.beginPath(); g.arc(a[0], a[1], w * 1.1, 0, TAU); g.fill(); }
        g.lineCap = 'butt';
      }
    },
    feel(s, io) {
      const P = io.P, span = d2r(P.span), d = s.draw || 0, peak = 0.6 * P.pull / 100 / 0.6;   // bias is x cap (max 0.6)
      const A = { det: Math.round(360 / P.aim), detA: 0.035, c: 0.06, lo: d2r(-5.5 * P.aim), hi: d2r(35.5 * P.aim), wk: 0.8 };
      if (A.det > 120) { A.det = 0; }
      const B = { lo: -d2r(4), hi: span * 1.01, wk: 0.8, bias: -Math.min(0.6, peak * 0.6) * Math.max(0.08, F(Math.min(1, d))), c: 0.04 };
      return [A, B];
    },
  });
  // the nock (where the string holds the arrow): brace height at rest, pulled back along the arrow line with the draw
  function nockPos(s, d) {
    const el = d2r(s.el || 0), f = [0, Math.sin(el), Math.cos(el)], back = 0.16 + 0.08 * d + 0.62 * d;
    return [BOW[0], BOW[1] - back * f[1], BOW[2] - back * f[2]];
  }
})();
