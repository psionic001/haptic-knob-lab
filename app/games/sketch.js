'use strict';
// Sketch Pad (5 Dec, psionic001: "sketch toy"). Two-knob drawing toy: knob A moves the stylus left/right, knob B up/down.
// Feel: the fine grit of the stylus gears, a little drag, and a hard stop at the frame on each knob.
(() => {
  const G = window.HKG; if (!G) return;
  const { TAU, d2r, clamp, COL, text } = G;
  G.register({
    idx: 0, name: 'Sketch Pad', sub: 'Draw with two knobs', knobs: ['left / right', 'up / down'],
    icon: '<rect x="2.5" y="4" width="19" height="15" rx="2.5"/><rect x="5" y="6.5" width="14" height="9" rx="1"/><path d="M7 13.5l3-4 2.5 2.5 2-3"/><circle cx="5.5" cy="17.5" r="1"/><circle cx="18.5" cy="17.5" r="1"/>',
    desc: 'A drawing toy with two knobs: knob A draws left and right, knob B up and down. Turn both together for slopes and curves. You feel the fine grit of the stylus gears and a hard stop when the stylus reaches the frame. Shake to erase clears the screen (and shakes both knobs).',
    params: [
      { k: 'turns', label: 'Knob turns across the screen', min: 0.5, max: 4, step: 0.25, def: 1.5, unit: ' turns' },
      { k: 'grit', label: 'Gear grit', min: 0, max: 100, step: 1, def: 40, unit: '%' },
      { k: 'drag', label: 'Drag', min: 0, max: 100, step: 1, def: 30, unit: '%' },
      { k: 'width', label: 'Line width', min: 1, max: 6, step: 0.5, def: 2, unit: ' px' }],
    actions: [{ label: 'Shake to erase', fn: s => { s.shakeT = 0.9; G.buzz('A', 0.25, 22, 600); G.buzz('B', 0.25, 22, 600); } }],
    create() { return { pts: [], shakeT: 0, last: null, oa: 0, ob: 0 }; },
    step(s, dt, io) {
      const P = io.P, span = P.turns * TAU, lx = span / 2, ly = span * 0.31, SLIP = d2r(8);
      // 6 Dec (psionic001: "if I keep turning at the bottom I have to un-turn multiple times"): a knob turned on past the
      // frame slips like a clutch once it is 8° into the wall (a deep wall would fling the knob when let go), so turning back moves the stylus again straight away.
      const ua = io.a - s.oa, ub = io.b - s.ob;
      if (ua > lx + SLIP) s.oa += ua - lx - SLIP; else if (ua < -lx - SLIP) s.oa += ua + lx + SLIP;
      if (ub > ly + SLIP) s.ob += ub - ly - SLIP; else if (ub < -ly - SLIP) s.ob += ub + ly + SLIP;
      const x = clamp((io.a - s.oa) / span, -0.5, 0.5), y = clamp(-(io.b - s.ob) / (span * 0.62), -0.5, 0.5);
      if (s.shakeT > 0) {
        s.shakeT -= dt;
        if (s.shakeT <= 0) { s.pts = []; s.last = null; }
      }
      if (!s.last || Math.hypot(x - s.last[0], y - s.last[1]) > 0.0015) { s.pts.push([x, y]); s.last = [x, y]; if (s.pts.length > 40000) s.pts.shift(); }
      s.x = x; s.y = y;
    },
    draw(g, r, s, io) {
      const P = io.P;
      const fw = Math.min(r.w - 40, (r.h - 70) / 0.7), fh = fw * 0.7, fx = r.x + (r.w - fw) / 2, fy = r.y + 6;
      const jig = s.shakeT > 0 ? Math.sin(s.shakeT * 60) * 6 * s.shakeT : 0;
      g.translate(jig, 0);
      // frame
      const fr = g.createLinearGradient(fx, fy, fx, fy + fh);
      fr.addColorStop(0, '#0f766e'); fr.addColorStop(1, '#134e4a');
      g.fillStyle = fr; G.panel(g, fx, fy, fw, fh, 22); g.fill();
      const m = 26, sx = fx + m, sy = fy + m, sw = fw - 2 * m, sh = fh - 2 * m;
      const scr = g.createLinearGradient(sx, sy, sx + sw, sy + sh);
      scr.addColorStop(0, '#cfd6db'); scr.addColorStop(1, '#aeb7be');
      g.fillStyle = scr; G.panel(g, sx, sy, sw, sh, 8); g.fill();
      g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 2; g.stroke();
      text(g, 'SKETCH PAD', fx + fw / 2, fy + 13, 11, '#ccfbf1', 'center', 800);
      // drawing
      const X = u => sx + (u + 0.5) * sw, Y = v => sy + (v + 0.5) * sh;
      g.save(); G.panel(g, sx, sy, sw, sh, 8); g.clip();
      g.globalAlpha = s.shakeT > 0 ? clamp(s.shakeT / 0.9, 0, 1) : 1;
      g.strokeStyle = '#3f474f'; g.lineWidth = P.width; g.lineJoin = 'round'; g.lineCap = 'round';
      g.beginPath();
      s.pts.forEach((p, i) => (i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1]))));
      g.stroke();
      g.globalAlpha = 1;
      g.fillStyle = '#111827'; g.beginPath(); g.arc(X(s.x || 0), Y(s.y || 0), 2.6, 0, TAU); g.fill();
      g.restore();
      text(g, 'A ⟷', fx + 40, fy + fh - 12, 11, '#ccfbf1', 'center', 800);
      text(g, 'B ↕', fx + fw - 40, fy + fh - 12, 11, '#ccfbf1', 'center', 800);
    },
    feel(s, io) {
      const P = io.P, span = P.turns * TAU;
      const base = { det: 72, detA: 0.1 * P.grit / 100, f: 0.1 * P.drag / 100, c: 0.15 * P.drag / 100, wk: 0.5 };   // wk 0.5 (6 Dec, games study): with the clutch slip a firmer frame wall (0.8) rang at 50-100 % cap
      return [Object.assign({ lo: s.oa - span / 2, hi: s.oa + span / 2 }, base), Object.assign({ lo: s.ob - span * 0.31, hi: s.ob + span * 0.31 }, base)];
    },
  });
})();
