'use strict';
// Crane Drop (5 Dec, invented demo). A tower crane with a swinging load. Knob A drives the trolley along the jib,
// knob B winds the hoist (clockwise lowers). Real pendulum physics: the load swings when the trolley starts and
// stops, faster on a short rope, and winding in makes a swing grow. Feel: the swinging load tugs the trolley knob,
// the hoist knob carries the load's weight (with a brake so it does not run away), bumps and touchdowns are taps.
// Set each crate down gently on the lit pad.
(() => {
  const G = window.HKG; if (!G) return;
  const { TAU, d2r, r2d, clamp, COL, text } = G;
  const g0 = 9.81, JIB = 30, CS = 2.4;
  const BLD = [[13, 0, 18, 11], [27, 0, 31, 6]];                          // buildings [x0, y0, x1, y1]
  const PADS = [[9, 0], [21.5, 0], [15.5, 11], [35, 0], [29, 6], [5, 0]];
  const surf = x => { let y = 0; for (const b of BLD) if (x + CS / 2 > b[0] && x - CS / 2 < b[2]) y = Math.max(y, b[3]); return y; };
  G.register({
    idx: 11, name: 'Crane Drop', sub: 'Swinging loads, gentle landings', knobs: ['trolley along the jib', 'hoist (clockwise lowers)'],
    knobsFor: P => (P.veh ? ['fly the drone along', 'tether winch (clockwise lowers)'] : ['trolley along the jib', 'hoist (clockwise lowers)']),
    icon: '<path d="M5 21V3h2v18M7 4h14M7 4l4 4M19 4v6"/><rect x="16.5" y="12" width="5" height="4"/><path d="M3 21h8"/>',
    desc: 'A tower crane. Knob A drives the trolley along the jib, knob B winds the hoist (clockwise lowers the load). The load swings like a real pendulum: start and stop smoothly, and catch the swing by moving under it. Or switch Machine to Delivery drone: knob A flies the drone along (it follows with a little lag and tilts as it speeds up), knob B lets the parcel down on its tether. Set each crate down gently on the green pad: under 1 m/s, close to the centre. You feel the swinging load tug the trolley, the weight on the hoist, and every bump and touchdown.',
    params: [
      { k: 'veh', label: 'Machine', type: 'choice', options: [{ v: 0, label: 'Tower crane' }, { v: 1, label: 'Delivery drone' }], def: 0, restart: true },
      { k: 'tgain', label: 'Trolley travel per knob turn', min: 2, max: 12, step: 0.5, def: 5, unit: ' m' },
      { k: 'hgain', label: 'Rope per hoist knob turn', min: 2, max: 12, step: 0.5, def: 5, unit: ' m' },
      { k: 'swing', label: 'Swing feel', min: 0, max: 100, step: 1, def: 60, unit: '%' },
      { k: 'weight', label: 'Load weight feel', min: 0, max: 100, step: 1, def: 40, unit: '%' },
      { k: 'damp', label: 'Swing damping (air)', min: 0, max: 100, step: 1, def: 10, unit: '%' }],
    create(P, io) { return { a0: io.a, b0: io.b, x: 4, v: 0, acc: 0, l: 6, lv: 0, ph: 0, pw: 0, rest: false, pad: 0, done: 0, t: 0, msg: '', msgT: 0, placed: [], run: 'go' }; },
    step(s, dt, io) {
      const P = io.P;
      s.t += dt; s.msgT = Math.max(0, s.msgT - dt);
      let x = clamp(4 + (io.a - s.a0) / TAU * P.tgain, 2, JIB + 6);
      // 6 Dec v0.6.2 (psionic001: "option to switch to drone delivery"): a drone follows the knob with a little lag, like a
      // real multirotor reaching a new position, and tilts into the move; the parcel hangs on a winch tether
      if (P.veh) { s.dx = s.dx === undefined ? x : s.dx; s.dx += (x - s.dx) * clamp(dt / 0.35, 0, 1); x = s.dx; }
      const l = clamp(6 + (io.b - s.b0) / TAU * P.hgain, 2, JIB - 1);
      const v = (x - s.x) / Math.max(dt, 1e-3);
      s.acc += ((v - s.v) / Math.max(dt, 1e-3) - s.acc) * clamp(dt / 0.03, 0, 1);
      s.lv = (l - s.l) / Math.max(dt, 1e-3); s.x = x; s.v = v; s.l = l;
      const hookY = JIB - 1;
      if (s.rest) {                                                          // crate sitting on something: rope slack until it is lifted
        if (hookY - l - 0.4 - CS / 2 > s.restY + 0.01 || Math.abs(x - s.restX) > l * 0.5) { s.rest = false; s.ph = Math.asin(clamp((s.restX - x) / l, -0.9, 0.9)); s.pw = 0; }
        else return;
      }
      const n = Math.ceil(dt / 0.002), h = dt / n;
      for (let i = 0; i < n; i++) {
        const al = -(g0 / l) * Math.sin(s.ph) - (s.acc / l) * Math.cos(s.ph) - 2 * (s.lv / l) * s.pw - 0.02 * P.damp * s.pw;
        s.pw += al * h; s.ph += s.pw * h;
      }
      const cx = x + l * Math.sin(s.ph), cy = hookY - l * Math.cos(s.ph) - 0.4 - CS / 2;
      s.cx = cx; s.cy = cy;
      // bumping into a building's side
      for (const b of BLD) if (cx + CS / 2 > b[0] && cx - CS / 2 < b[2] && cy - CS / 2 < b[3] - 0.3) {
        const left = Math.abs(cx + CS / 2 - b[0]) < Math.abs(cx - CS / 2 - b[2]);
        const vx = s.v + l * s.pw * Math.cos(s.ph);
        if (Math.abs(vx) > 0.05) G.tap('A', clamp(Math.abs(vx) / 3, 0.15, 0.8), 75, vx > 0 ? -1 : 1);
        s.pw = -s.pw * 0.3; s.ph += (left ? -1 : 1) * 0.01;
      }
      // touchdown
      const floor = surf(cx);
      if (cy - CS / 2 <= floor) {
        const vy = -(s.lv * Math.cos(s.ph)) + l * s.pw * Math.sin(s.ph), vx = s.v + l * s.pw * Math.cos(s.ph), sp = Math.hypot(vx, vy);
        G.tap('B', clamp(sp / 2.5, 0.15, 1), 60, -1); G.tap('A', clamp(Math.abs(vx) / 2.5, 0.05, 0.6), 60, vx > 0 ? 1 : -1);
        s.rest = true; s.restX = cx; s.restY = floor + CS / 2; s.ph = 0; s.pw = 0;
        const pd = PADS[s.pad];
        if (Math.abs(cx - pd[0]) < 1 && Math.abs(floor - pd[1]) < 0.1 && sp < 1.0) {
          s.placed.push([cx, floor]); s.done++; s.msg = `Crate ${s.done} placed (${sp.toFixed(1)} m/s)`; s.msgT = 2;
          s.pad = (s.pad + 1) % PADS.length; s.rest = false; s.ph = 0; s.pw = 0;
          s.l = 6; s.b0 = io.b; s.msg += ': next crate hooked on'; G.buzz('B', 0.1, 70, 150);   // a fresh crate on a short rope
          if (s.done >= 5) { s.run = 'done'; }
        } else { s.msg = Math.abs(cx - pd[0]) >= 1 || Math.abs(floor - pd[1]) >= 0.1 ? 'Not on the pad: lift it again' : `Too hard (${sp.toFixed(1)} m/s): lift and try again`; s.msgT = 2; }
      }
    },
    draw(g, r, s, io) {
      const W = r.w - 16, H = r.h - 80, L = r.x + 8, top = r.y + 6, sc = Math.min(W / 42, (H - 10) / (JIB + 2)), gy = top + H - 8;
      const X = x => L + 10 + x * sc, Y = y => gy - y * sc;
      const sky = g.createLinearGradient(0, top, 0, gy); sky.addColorStop(0, '#1e3a5f'); sky.addColorStop(1, '#94a3b8');
      g.save(); G.panel(g, L, top, W, H, 10); g.clip(); g.fillStyle = sky; g.fillRect(L, top, W, H);
      g.fillStyle = '#57534e'; g.fillRect(L, gy, W, 10);
      for (const b of BLD) { g.fillStyle = '#334155'; g.fillRect(X(b[0]), Y(b[3]), (b[2] - b[0]) * sc, (b[3] - b[1]) * sc); g.fillStyle = '#fde68a'; for (let wy = b[1] + 1; wy < b[3] - 0.5; wy += 2) for (let wx = b[0] + 0.7; wx < b[2] - 0.5; wx += 1.6) g.fillRect(X(wx), Y(wy + 0.8), 0.6 * sc, 0.7 * sc); }
      const pd = PADS[s.pad];
      g.fillStyle = (s.t % 0.8) < 0.5 ? '#22c55e' : '#15803d'; g.fillRect(X(pd[0] - 1.3), Y(pd[1] + 0.25), 2.6 * sc, 0.25 * sc);
      g.strokeStyle = '#22c55e'; g.lineWidth = 2; g.beginPath(); g.moveTo(X(pd[0] + 1.3), Y(pd[1])); g.lineTo(X(pd[0] + 1.3), Y(pd[1] + 2.2)); g.stroke();
      g.fillStyle = '#22c55e'; g.beginPath(); g.moveTo(X(pd[0] + 1.3), Y(pd[1] + 2.2)); g.lineTo(X(pd[0] + 2.3), Y(pd[1] + 1.9)); g.lineTo(X(pd[0] + 1.3), Y(pd[1] + 1.6)); g.fill();
      for (const p of s.placed.slice(-6)) { g.fillStyle = io.P.veh ? '#a8875a' : '#b45309'; g.fillRect(X(p[0] - CS / 2), Y(p[1] + CS), CS * sc, CS * sc); }
      const drone = !!io.P.veh;
      const hookY = JIB - 1, tx = X(s.x), ty = Y(JIB);
      // tower and jib (crane) or nothing but sky (drone)
      if (!drone) {
      g.strokeStyle = '#facc15'; g.lineWidth = 3;
      g.strokeRect(X(0), Y(JIB + 2), 1.6 * sc, (JIB + 2) * sc);
      for (let y = 0; y < JIB; y += 2) { g.beginPath(); g.moveTo(X(0), Y(y)); g.lineTo(X(1.6), Y(y + 2)); g.stroke(); }
      g.beginPath(); g.moveTo(X(0), Y(JIB)); g.lineTo(X(JIB + 8), Y(JIB)); g.moveTo(X(0), Y(JIB + 1.4)); g.lineTo(X(JIB + 8), Y(JIB + 0.4)); g.stroke();
      g.fillStyle = '#e5e7eb'; g.fillRect(tx - 0.8 * sc, ty, 1.6 * sc, 0.6 * sc);
      } else {                                                                            // the delivery drone
        const tilt = clamp(s.acc * 0.06, -0.35, 0.35);
        g.save(); g.translate(tx, ty); g.rotate(tilt);
        g.strokeStyle = '#1f2937'; g.lineWidth = Math.max(2, 0.18 * sc);
        g.beginPath(); g.moveTo(-1.6 * sc, -0.2 * sc); g.lineTo(1.6 * sc, -0.2 * sc); g.stroke();
        for (const sd of [-1, 1]) {
          g.fillStyle = '#374151'; g.fillRect(sd * 1.6 * sc - 0.15 * sc, -0.5 * sc, 0.3 * sc, 0.35 * sc);          // motor
          const w = Math.abs(Math.sin(s.t * 40 + sd)) * 0.9 + 0.1;                                                // spinning prop blur
          g.fillStyle = 'rgba(203,213,225,.55)'; g.beginPath(); g.ellipse(sd * 1.6 * sc, -0.55 * sc, 1.0 * sc * w, 0.08 * sc + 1, 0, 0, TAU); g.fill();
        }
        g.fillStyle = '#e5e7eb'; G.panel(g, -0.75 * sc, -0.45 * sc, 1.5 * sc, 0.65 * sc, 0.2 * sc); g.fill();
        g.fillStyle = '#0ea5e9'; g.fillRect(-0.75 * sc, -0.12 * sc, 1.5 * sc, 0.1 * sc);
        g.fillStyle = (s.t % 1) < 0.15 ? '#ef4444' : '#7f1d1d'; g.beginPath(); g.arc(0.6 * sc, 0.15 * sc, Math.max(1.5, 0.1 * sc), 0, TAU); g.fill();
        g.strokeStyle = '#9ca3af'; g.lineWidth = Math.max(1.5, 0.1 * sc);                                       // landing legs
        for (const sd of [-1, 1]) { g.beginPath(); g.moveTo(sd * 0.5 * sc, 0.2 * sc); g.lineTo(sd * 0.8 * sc, 0.6 * sc); g.stroke(); }
        g.restore();
      }
      const cx = s.rest ? s.restX : s.cx || s.x, cy = s.rest ? s.restY : s.cy || 10;
      g.strokeStyle = '#111827'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(tx, ty + 0.6 * sc);
      if (s.rest) g.quadraticCurveTo((tx + X(cx)) / 2, Y(cy + CS / 2 + 0.4) + 20, X(cx), Y(cy + CS / 2 + 0.4)); else g.lineTo(X(cx), Y(cy + CS / 2 + 0.4));
      g.stroke();
      g.fillStyle = drone ? '#c8a26b' : '#d97706'; g.fillRect(X(cx - CS / 2), Y(cy + CS / 2), CS * sc, CS * sc);
      g.strokeStyle = drone ? '#8b6b3e' : '#78350f'; g.lineWidth = 2; g.strokeRect(X(cx - CS / 2), Y(cy + CS / 2), CS * sc, CS * sc);
      if (drone) { g.fillStyle = 'rgba(250,250,240,.75)'; g.fillRect(X(cx - 0.12), Y(cy + CS / 2), 0.24 * sc, CS * sc); }    // parcel tape
      g.restore();
      text(g, `${io.P.veh ? 'Parcels delivered' : 'Crates placed'} ${s.done} / 5`, L + W - 16, top + 20, 15, '#fff', 'right', 800);
      text(g, `Time ${s.t.toFixed(0)} s   Swing ${Math.abs(r2d(s.ph)).toFixed(0)}°`, L + W - 16, top + 40, 12, '#e2e8f0', 'right', 700);
      if (s.msgT > 0) text(g, s.msg, L + W / 2, top + 22, 15, '#fde68a', 'center', 800);
      if (s.run === 'done') G.banner(g, r, `All 5 crates placed in ${s.t.toFixed(0)} s`, 'New game to go again', COL.green);
    },
    feel(s, io) {
      const P = io.P;
      const A = { c: 0.12, f: 0.03, lo: s.a0 + (2 - 4) / P.tgain * TAU, hi: s.a0 + (JIB + 6 - 4) / P.tgain * TAU, wk: 0.8 };
      const B = { c: 0.1, f: 0.12, lo: s.b0 + (2 - 6) / P.hgain * TAU, hi: s.b0 + (JIB - 1 - 6) / P.hgain * TAU, wk: 0.8 };
      if (!s.rest && s.run === 'go') {
        A.bias = Math.round(clamp(Math.sin(s.ph) * 1.2 * P.swing / 100, -0.4, 0.4) * 1000) / 1000;   // the rope pulls the trolley towards the load
        B.bias = Math.round(0.1 * P.weight / 100 * 1000) / 1000;                                     // the weight pulls rope out (clockwise)
      }
      return [A, B];
    },
  });
})();
