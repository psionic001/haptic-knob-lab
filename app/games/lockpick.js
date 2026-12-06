'use strict';
// Lock Pick (5 Dec, psionic001: "Give me a difficult puzzle"; rebuilt 6 Dec: "two pins per slot, and a break line. Pins
// must be variable length, allow for spool pins and simple pins and randomised types and lengths. I should be able
// to do this with my eyes closed or option to hide the barrel interface").
// A real pin-tumbler lock. Each chamber holds a KEY PIN (brass, random length) under a DRIVER PIN (steel: plain, or a
// SPOOL with a narrow waist) pushed down by a spring. The lock opens when every gap between key pin and driver sits
// exactly on the SHEAR LINE (the break between the plug and the housing).
// Knob A = tension wrench (a small clockwise turn; it springs back). Knob B = pick: clockwise lifts the stack above
// it; anticlockwise past the stop moves the pick to the next chamber. Under tension only ONE stack binds at a time
// (random order): it feels stiff and scratchy, the others light and springy. Lift the binding stack until the gap
// reaches the shear line: it SETS (a click in the pick, a small give in the wrench).
// Spool pins: lifting one gives a FALSE SET first: a big give in the wrench, as if it set. Lifting it further pushes
// the wrench back (counter-rotation); you must EASE the tension a little and let the plug turn back while you lift,
// or the spool's waist stays caught. Too much tension and a stack seizes; too little and nothing sets; lift a set
// stack too far and the key pin crosses the shear line and jams. Let the tension off and every set pin drops.
(() => {
  const G = window.HKG; if (!G) return;
  const { TAU, d2r, r2d, clamp, COL, text } = G;
  const LIP = 0.12;                                     // a spool's lower lip, below the full set height (lift units)
  G.register({
    idx: 7, name: 'Lock Pick', sub: 'A difficult puzzle, by feel', knobs: ['tension wrench', 'pick (lift / next pin)'],
    icon: '<rect x="3" y="9" width="14" height="10" rx="2"/><path d="M6 9V6a4 4 0 0 1 8 0v3"/><path d="M10 13v3M17 14h5"/>',
    desc: 'Pick a real pin-tumbler lock by feel. Every chamber has a key pin and a driver pin of random lengths; the gap between them has to sit on the shear line. Knob A is the tension wrench: a small clockwise turn. Knob B is the pick: clockwise lifts the stack above it; anticlockwise past the stop moves to the next chamber. Only one stack binds at a time: stiff and scratchy. Lift it until it clicks (set). Spool pins give a false set first (a big give in the wrench); lift on and the wrench pushes back: ease the tension a little and keep lifting until it really sets. Too much tension seizes a pin, lifting a set pin too far jams it, and letting go of the tension drops them all. View: Eyes closed hides the lock completely.',
    params: [
      { k: 'pins', label: 'Chambers', min: 3, max: 7, step: 1, def: 5, unit: '', restart: true },
      { k: 'spool', label: 'Spool pins (security pins)', min: 0, max: 100, step: 5, def: 40, unit: '%', restart: true },
      { k: 'diff', label: 'Difficulty (tension window)', min: 0, max: 100, step: 1, def: 50, unit: '%', restart: true },
      { k: 'view', label: 'View', type: 'choice', options: [{ v: 1, label: 'Show pins (learn)' }, { v: 0, label: 'Lock only' }, { v: 2, label: 'Eyes closed' }], def: 0 },
      { k: 'tspan', label: 'Wrench: knob turn for full tension', min: 15, max: 90, step: 5, def: 35, unit: '°' },
      { k: 'pspan', label: 'Pick: knob turn for full lift', min: 30, max: 180, step: 5, def: 80, unit: '°' }],
    create(P) {
      const n = P.pins, R = Math.random, order = [...Array(n).keys()].sort(() => R() - 0.5);
      const kL = Array.from({ length: n }, () => 0.15 + 0.55 * R());            // key pin lengths (lift units)
      const shear = kL.map(k => 1 - k);                                         // lift that puts the gap on the shear line
      const dL = Array.from({ length: n }, () => 0.45 + 0.3 * R());              // driver lengths
      let spool = Array.from({ length: n }, () => R() < P.spool / 100);
      if (P.spool > 0 && !spool.some(Boolean)) spool[Math.floor(R() * n)] = true;
      const df = P.diff / 100;
      return { n, order, kL, shear, dL, spool, set: Array(n).fill(false), fs: Array(n).fill(false), over: -1, sel: 0, selArmed: true,
               t: 0, run: 'pick', tens: 0, lift: 0, tmin: 0.18 + 0.1 * df, tmax: 0.75 - 0.3 * df, seizeH: null, pinH: Array(n).fill(0),
               msg: '', msgT: 0, opened: 0, counter: 0 };
    },
    step(s, dt, io) {
      const P = io.P;
      s.tens = clamp(io.a / d2r(P.tspan), 0, 1.6);
      s.lift = clamp(io.b / d2r(P.pspan), 0, 1.25);
      if (s.run === 'open') return;
      s.t += dt; s.msgT = Math.max(0, s.msgT - dt);
      const allSet = s.set.every(Boolean) && s.over < 0;
      if (allSet) {
        s.run = 'turning';
        s.opened = clamp((io.a - d2r(P.tspan) * 0.2) / d2r(40), 0, 1);
        if (io.a >= d2r(P.tspan) * 0.2 + d2r(40)) { s.run = 'open'; G.tap('A', 1, 70, 1); G.tap('B', 0.5, 70, 1); }
        return;
      }
      // tension off: every set pin falls back, a false set is lost, an overset pin comes free
      if (s.tens < 0.08 && (s.set.some(Boolean) || s.fs.some(Boolean) || s.over >= 0)) {
        const k = s.set.filter(Boolean).length + s.fs.filter(Boolean).length;
        s.set.fill(false); s.fs.fill(false); s.over = -1;
        if (k) { G.tap('A', 0.3, 40, -1); s.msg = 'Tension off: pins dropped'; s.msgT = 1.2; }
      }
      // moving the pick along
      if (io.b < -d2r(15) && s.selArmed) { s.sel = (s.sel + 1) % s.n; s.selArmed = false; G.tap('B', 0.25, 60, -1); s.seizeH = null; }
      if (io.b > -d2r(5)) s.selArmed = true;
      const i = s.sel, bind = s.over < 0 ? s.order.find(j => !s.set[j]) : -1;
      const rest = s.set[i] ? s.shear[i] : 0;
      s.binding = i === bind && s.tens >= 0.08;
      for (let j = 0; j < s.n; j++) s.pinH[j] = s.set[j] ? 0 : 0;               // a set stack's key pin drops back free
      if (s.lift >= 0) s.pinH[i] = s.lift;
      const inWin = s.tens >= s.tmin && s.tens <= s.tmax, soft = s.tmin + 0.5 * (s.tmax - s.tmin);
      // too much tension: the binding stack seizes where it is
      let hold = null;
      if (s.binding && s.tens > s.tmax) hold = Math.max(rest, s.lift);
      // spool pin, binding: the lip catches first (false set), then the waist needs the tension eased to come through
      s.counter = 0;
      if (s.binding && s.spool[i] && !s.set[i]) {
        const lipH = s.shear[i] - LIP;
        if (!s.fs[i] && inWin && s.lift >= lipH) {
          s.fs[i] = true; G.tap('A', 0.75, 60, 1); G.tap('B', 0.3, 70, -1);
          if (P.view === 1) { s.msg = 'False set: a spool!'; s.msgT = 1.4; }
        }
        if (s.fs[i]) {
          s.counter = clamp((s.lift - lipH) / LIP, 0, 1);
          if (s.tens > soft && s.lift > lipH + 0.03) hold = lipH + 0.03;      // waist caught: ease the tension
        }
      }
      if (hold !== null) { if (s.seizeH === null) s.seizeH = hold; s.pinH[i] = Math.min(s.lift, s.seizeH); }
      else s.seizeH = null;
      const canSet = s.binding && inWin && s.lift >= s.shear[i] && (!s.spool[i] || (s.fs[i] && s.tens <= soft));
      if (canSet) {
        s.set[i] = true; s.fs[i] = false; s.seizeH = null;
        G.tap('B', 0.6, 92, -1); G.tap('A', 0.45, 85, 1);
      } else if (s.set[i] && s.over < 0 && s.tens >= 0.08 && s.lift > s.shear[i] + 0.15) {
        s.over = i; s.overA = io.a; G.tap('B', 0.35, 25, 1);
        if (P.view !== 2) { s.msg = 'Something feels jammed...'; s.msgT = 1.5; }
      }
    },
    draw(g, r, s, io) {
      const P = io.P, W = r.w - 16, H = r.h - 80, L = r.x + 8, top = r.y + 6, view = P.view;
      g.fillStyle = '#0b1020'; G.panel(g, L, top, W, H, 10); g.fill();
      const k = s.set.filter(Boolean).length, n = s.n;
      if (view === 2) {                                                         // eyes closed: no lock on screen at all
        text(g, 'Eyes closed', L + W / 2, top + H * 0.4, 30, '#334155', 'center', 800);
        text(g, `Wrench on knob A, pick on knob B · ${n} chambers`, L + W / 2, top + H * 0.4 + 36, 13, '#475569', 'center', 700);
        text(g, `Time ${s.t.toFixed(0)} s`, L + 16, top + 20, 14, '#64748b', 'left', 800);
        if (s.run === 'turning') text(g, 'The plug turns! Keep turning the wrench', L + W / 2, top + 22, 15, COL.green, 'center', 800);
        if (s.run === 'open') G.banner(g, r, `Unlocked in ${s.t.toFixed(0)} s, eyes closed`, 'New game for a new lock', COL.green);
        return;
      }
      const show = view === 1;
      const lw = Math.min(W - 60, 92 * n + 100), lx = L + (W - lw) / 2, ly = top + 50, lh = H - 110;
      const shearY = ly + lh * 0.5, keyway = ly + lh * 0.9, LU = keyway - 4 - shearY, pinW = Math.min(26, (lw - 120) / n * 0.55);
      const turn = s.run === 'open' ? 1 : s.opened || 0;
      g.fillStyle = '#9c7a45'; G.panel(g, lx, ly, lw, lh, 14); g.fill();                       // housing
      g.save(); g.translate(0, turn * 6);
      g.fillStyle = '#d4b06a'; g.fillRect(lx + 16, shearY, lw - 32, keyway + 14 - shearY);      // plug
      g.restore();
      g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 1.5; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(lx + 6, shearY); g.lineTo(lx + lw - 6, shearY); g.stroke(); g.setLineDash([]);
      text(g, 'shear line', lx + lw - 10, shearY - 9, 10, 'rgba(255,255,255,.75)', 'right', 700);
      g.fillStyle = '#1f2937'; g.fillRect(lx + 16, keyway - 4, lw - 32, 16);
      const PX = j => lx + 60 + j * ((lw - 120) / Math.max(1, n - 1));
      for (let j = 0; j < n; j++) {
        const px = PX(j);
        g.fillStyle = '#2a2116'; g.fillRect(px - pinW / 2 - 3, ly + 8, pinW + 6, keyway - 4 - ly - 8);
        if (show) {
          const h = s.pinH[j], kTop = keyway - 4 - h * LU - s.kL[j] * LU, kBot = keyway - 4 - h * LU;
          // driver sits on the key pin, or on the plug's top (the ledge) once set
          const dBot = s.set[j] ? shearY : Math.min(kTop, shearY + (s.fs[j] ? 0 : LU));
          const dTop = dBot - s.dL[j] * LU;
          // key pin (brass, pointed bottom)
          g.fillStyle = s.over === j ? '#ef4444' : '#eab308';
          g.beginPath(); g.moveTo(px - pinW / 2, kTop); g.lineTo(px + pinW / 2, kTop); g.lineTo(px + pinW / 2, kBot - 6); g.lineTo(px, kBot); g.lineTo(px - pinW / 2, kBot - 6); g.closePath(); g.fill();
          // driver (steel): plain, or a spool with a waist
          g.fillStyle = '#cbd5e1';
          if (s.spool[j]) {
            const a = dTop, b = dBot, m1 = a + (b - a) * 0.3, m2 = a + (b - a) * 0.7, w = pinW / 2, nw = pinW * 0.22;
            g.beginPath(); g.moveTo(px - w, a); g.lineTo(px + w, a); g.lineTo(px + w, m1); g.lineTo(px + nw, m1 + 3); g.lineTo(px + nw, m2 - 3); g.lineTo(px + w, m2);
            g.lineTo(px + w, b); g.lineTo(px - w, b); g.lineTo(px - w, m2); g.lineTo(px - nw, m2 - 3); g.lineTo(px - nw, m1 + 3); g.lineTo(px - w, m1); g.closePath(); g.fill();
          } else g.fillRect(px - pinW / 2, dTop, pinW, dBot - dTop);
          g.strokeStyle = '#94a3b8'; g.lineWidth = 2; g.beginPath();                              // spring
          for (let q = 0; q <= 12; q++) { const yy = ly + 10 + (dTop - ly - 10) * q / 12; g.lineTo(px + (q % 2 ? pinW * 0.3 : -pinW * 0.3), yy); } g.stroke();
          if (s.set[j]) text(g, '✓', px, ly - 14, 16, COL.green, 'center', 800);
          else if (s.fs[j]) text(g, '½', px, ly - 14, 15, COL.amber, 'center', 800);
          if (s.spool[j]) text(g, 'spool', px, keyway + 24, 10, '#94a3b8', 'center', 700);
        } else text(g, String(j + 1), px, ly - 14, 13, '#e6ecf8', 'center', 800);
      }
      // the pick under the selected chamber
      const px = PX(s.sel), tipY = keyway - 4 - s.lift * LU;
      g.strokeStyle = '#94a3b8'; g.lineWidth = 5; g.lineCap = 'round';
      g.beginPath(); g.moveTo(lx - 50, keyway + 8); g.lineTo(px - 14, keyway + 4); g.quadraticCurveTo(px - 4, keyway + 2, px, tipY); g.stroke();
      g.fillStyle = COL.violet; g.beginPath(); g.moveTo(px, ly - 28); g.lineTo(px - 7, ly - 38); g.lineTo(px + 7, ly - 38); g.fill();
      // tension gauge (its sweet spot shown when learning)
      const gx = L + 20, gy = top + H - 30, gw = 220;
      g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(gx, gy, gw, 12);
      if (show) {
        g.fillStyle = 'rgba(34,197,94,.35)'; g.fillRect(gx + gw * s.tmin / 1.6, gy, gw * (s.tmax - s.tmin) / 1.6, 12);
        const soft = s.tmin + 0.5 * (s.tmax - s.tmin); g.fillStyle = 'rgba(34,197,94,.35)'; g.fillRect(gx + gw * s.tmin / 1.6, gy + 12, gw * (soft - s.tmin) / 1.6, 4);
      }
      g.fillStyle = COL.teal; g.fillRect(gx, gy, gw * s.tens / 1.6, 12);
      text(g, 'tension', gx, gy - 10, 11, '#c8d3ee', 'left', 700);
      if (show && s.binding) text(g, `chamber ${s.sel + 1} is binding${s.fs[s.sel] ? ': ease the tension and lift' : ''}`, gx + gw + 14, gy + 6, 12, COL.amber, 'left', 700);
      text(g, `Time ${s.t.toFixed(0)} s`, L + 16, top + 20, 14, '#e6ecf8', 'left', 800);
      if (show) text(g, `Set ${k} of ${n}`, L + 16, top + 40, 13, COL.green, 'left', 700);
      if (s.msgT > 0) text(g, s.msg, L + W / 2, top + 22, 15, COL.amber, 'center', 800);
      if (s.run === 'turning') text(g, 'The plug turns! Keep turning the wrench clockwise', L + W / 2, top + 22, 15, COL.green, 'center', 800);
      if (s.run === 'open') G.banner(g, r, `Unlocked in ${s.t.toFixed(0)} s`, 'New game for a new lock', COL.green);
    },
    feel(s, io) {
      const P = io.P, tsp = d2r(P.tspan), psp = d2r(P.pspan);
      if (s.run !== 'pick') return [{ lo: -d2r(5), hi: tsp * 0.2 + d2r(45), wk: 0.8, f: 0.04, c: 0.1 }, { lo: -d2r(25), hi: psp * 1.25, wk: 0.8, c: 0.05 }];
      // the wrench: a spring back to rest; each set pin lets the plug give ~2°, a false set ~7°
      const give = d2r(2) * s.set.filter(Boolean).length + (s.fs.some(Boolean) ? d2r(7) : 0);
      const A = { k: 0.35, x0: give, lo: -d2r(5), hi: tsp * 1.6, wk: 0.8, c: 0.12 };
      if (s.counter > 0) A.bias = -Math.round(0.25 * s.counter * 100) / 100;      // spool counter-rotation pushes the wrench back
      const B = { lo: -d2r(25), hi: psp * 1.25, wk: 0.8, c: 0.08 };
      const i = s.sel;
      if (s.set[i]) {                     // a set stack: its key pin lifts free until it meets the driver on the ledge
        if (s.lift >= s.shear[i] - 0.02) { B.k = 0.6; B.x0 = (s.shear[i] - 0.02) * psp; } else { B.k = 0.05; B.x0 = 0; }
      } else { B.k = s.fs[i] ? 0.65 : s.binding ? 0.55 : 0.14; B.x0 = 0; }
      if (s.binding && !s.set[i] && io.b > d2r(2)) {   // 6 Dec v0.6.2: no scratch at the bottom stop (pick off the pin); detents + friction against the wall chattered
        B.f = 0.08; B.det = 90; B.detA = 0.04;                                      // scratchy
        if (s.spool[i] && !s.fs[i] && s.lift > s.shear[i] - LIP - 0.06) B.detA = 0.08;   // the spool's lip grinding
      }
      if (s.seizeH !== null) B.hi = s.seizeH * psp;
      if (s.over >= 0) A.hi = Math.min(A.hi, Math.max(d2r(3), s.overA + d2r(1)));   // jammed: the plug will not turn further
      return [A, B];
    },
  });
})();
