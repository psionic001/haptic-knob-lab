'use strict';
// Handheld LCD game helpers (6 Dec v0.6.3, psionic001: two-button handheld LCD games, "we can treat the knob like a
// button press"). Shared by the LCD-style games (lcd_*.js). Original look: a pale grey-green LCD panel, dark
// segment sprites that switch on and off between fixed positions, faint "ghost" segments where every sprite could
// be, a 7-segment score, and short beeps.
// The knobs as buttons: each knob sits on a light spring at its rest position. A short twist either way past
// 12° is one press (you feel a click), and it must come back within 5° of rest before it can press again.
// Knob A is the LEFT button, knob B the RIGHT button (Knob roles can swap them, as in every game).
(() => {
  const G = window.HKG; if (!G) return;
  const { TAU, d2r, clamp } = G;
  const PRESS = d2r(12), REARM = d2r(5), WALL = d2r(24);
  const L = G.lcd = {};
  L.INK = '#1d2419'; L.GHOST = 'rgba(29,36,25,.07)'; L.BG = '#c5ccb4';
  L.buttons = (s, io) => {                                   // returns { A: pressed now?, B: pressed now? }
    const out = { A: false, B: false };
    s.btn = s.btn || { A: { a0: io.a, armed: true }, B: { a0: io.b, armed: true } };
    for (const K of ['A', 'B']) {
      const b = s.btn[K], d = (K === 'A' ? io.a : io.b) - b.a0;
      if (b.armed && Math.abs(d) > PRESS) { b.armed = false; out[K] = true; G.tap(K, 0.55, 90, d > 0 ? -1 : 1); }
      else if (!b.armed && Math.abs(d) < REARM) b.armed = true;
      b.d = d;
    }
    return out;
  };
  L.feel = s => {                                              // rocker-button feel: spring to rest, stops at ±24°
    const f = K => { const a0 = s.btn ? s.btn[K].a0 : 0; return { k: 0.3, x0: a0, c: 0.06, lo: a0 - WALL, hi: a0 + WALL, wk: 0.8 }; };
    return [f('A'), f('B')];
  };
  // sound: a short square-wave beep (made on demand; silent where there is no audio, e.g. the test harness)
  let AC = null;
  L.beep = (on, hz, ms) => {
    if (!on) return;
    try {
      if (!AC) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return; AC = new C(); }
      const o = AC.createOscillator(), v = AC.createGain(), t = AC.currentTime;
      o.type = 'square'; o.frequency.value = hz || 880; v.gain.setValueAtTime(0.05, t); v.gain.setValueAtTime(0, t + (ms || 60) / 1000);
      o.connect(v); v.connect(AC.destination); o.start(t); o.stop(t + (ms || 60) / 1000 + 0.02);
    } catch (e) { /* no sound */ }
  };
  // the LCD panel inside the game area: returns the drawing box (a 4:3 screen, centred)
  L.panel = (g, r) => {
    const W = r.w - 16, H = r.h - 80, sw = Math.min(W, H * 1.45), sh = sw / 1.45, x = r.x + 8 + (W - sw) / 2, y = r.y + 6 + (H - sh) / 2;
    g.fillStyle = '#2b2f36'; G.panel(g, x - 10, y - 10, sw + 20, sh + 20, 14); g.fill();
    const bg = g.createLinearGradient(x, y, x + sw, y + sh); bg.addColorStop(0, '#cdd4bc'); bg.addColorStop(1, '#b9c1a6');
    g.fillStyle = bg; G.panel(g, x, y, sw, sh, 6); g.fill();
    return { x, y, w: sw, h: sh, u: sw / 100 };              // u = one LCD unit (the screen is 100 units wide)
  };
  // draw a sprite (a function drawing in LCD units at 0,0) either lit or as a ghost
  L.sprite = (g, P, x, y, on, fn, sc) => {
    g.save(); g.translate(P.x + x * P.u, P.y + y * P.u); g.scale(P.u * (sc || 1), P.u * (sc || 1));
    g.fillStyle = g.strokeStyle = on ? L.INK : L.GHOST; fn(g); g.restore();
  };
  // 7-segment number (right-aligned at x, y = top, h = digit height in units)
  const SEG = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abfgcd'];
  L.number = (g, P, n, x, y, h, digits) => {
    const s = String(Math.max(0, n | 0)).padStart(digits || 3, ' '), w = h * 0.55, t = h * 0.13;
    for (let i = s.length - 1, k = 0; i >= 0; i--, k++) {
      const cx = x - k * (w + t * 2.2) - w, ch = s[i];
      const segs = { a: [0, 0, w, t], b: [w - t, 0, t, h / 2], c: [w - t, h / 2, t, h / 2], d: [0, h - t, w, t], e: [0, h / 2, t, h / 2], f: [0, 0, t, h / 2], g: [0, h / 2 - t / 2, w, t] };
      for (const k2 in segs) { const on = ch !== ' ' && SEG[+ch].includes(k2), q = segs[k2]; g.fillStyle = on ? L.INK : L.GHOST; g.fillRect(P.x + (cx + q[0]) * P.u, P.y + (y + q[1]) * P.u, q[2] * P.u, q[3] * P.u); }
    }
  };
  L.text = (g, P, t, x, y, size, on) => G.text(g, t, P.x + x * P.u, P.y + y * P.u, size * P.u, on === false ? L.GHOST : L.INK, 'center', 800);
  // a little LCD person (about 8 units tall), arms up or down; used by several games
  L.person = (g, armsUp) => {
    g.beginPath(); g.arc(0, -6.5, 1.3, 0, TAU); g.fill();
    g.fillRect(-0.9, -5, 1.8, 4); g.fillRect(-1.3, -1.2, 1, 3.2); g.fillRect(0.3, -1.2, 1, 3.2);
    if (armsUp) { g.fillRect(-2.6, -7.2, 0.9, 3); g.fillRect(1.7, -7.2, 0.9, 3); } else { g.fillRect(-2.4, -4.8, 0.9, 3); g.fillRect(1.5, -4.8, 0.9, 3); }
  };
  L.lives = (g, P, misses, x, y) => { for (let i = 0; i < 3; i++) L.sprite(g, P, x + i * 5, y, i < misses, gg => { gg.beginPath(); gg.moveTo(0, -2); gg.lineTo(1.8, 0); gg.lineTo(0, 2); gg.lineTo(-1.8, 0); gg.closePath(); gg.fill(); }); };
  L.COMMON = [{ k: 'sound', label: 'Beeps', type: 'choice', options: [{ v: 1, label: 'On' }, { v: 0, label: 'Off' }], def: 1 },
              { k: 'speed', label: 'Starting speed', min: 1, max: 5, step: 1, def: 2, unit: '' }];
  L.tickLen = (P, score) => clamp(0.75 - 0.08 * (P.speed - 1) - 0.004 * score, 0.22, 1);   // seconds per game step; speeds up with the score
})();
