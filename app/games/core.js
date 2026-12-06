'use strict';
/* Haptic Knob Lab - Games core (v0.6.0, psionic001, 5 Dec 2026).
   Every game is a two-knob demo (Pair kind 5). The game itself runs here on the screen; each frame it says how
   each knob should FEEL (springs, walls, drag, detents, taps, buzz, rumble: see engine.js gameTorque) and this
   file passes that to the 1 kHz loop: straight into the simulator's Pair, or to the live worker as a 'game'
   command. Every safety rule of the Two knob demo still applies (touch gate, ramp, caps, trips, STOP).
   Game files (app/games/*.js) call HKG.register({...}) and this file builds the Games menu once the page loaded. */
(() => {
  const H = window.HKL;
  if (!H) return;
  const { ctl, ctl2, pair, bridge, GAME, COL } = H;
  const { TAU, d2r, r2d, clamp, lerp, toRpm, GAME_NAMES } = HK;
  const STORE = 'hkl-games-v1';

  const defs = [];                 // registered games, by idx (= GAME_NAMES index)
  // 6 Dec (psionic001): "All these games should have axis reverse, and also axis switch to cope with left and right
  // favoured players". Every game gets these three settings; the game itself never sees the physical knobs, only
  // its own knob A and knob B (io.a / io.b), and its feel is turned round to match before it is sent.
  const DIR = [{ v: 0, label: 'Normal' }, { v: 1, label: 'Reversed' }];
  const COMMON = [
    { k: 'swap', label: 'Knob roles', type: 'choice', options: [{ v: 0, label: 'As shown' }, { v: 1, label: 'Swapped (left / right)' }], def: 0, restart: true },
    { k: 'revA', label: 'Knob A direction', type: 'choice', options: DIR, def: 0, restart: true },
    { k: 'revB', label: 'Knob B direction', type: 'choice', options: DIR, def: 0, restart: true }];
  const allParams = d => (d.params || []).concat(COMMON);
  const knobsOf = d => (d.knobsFor ? d.knobsFor(paramsOf(d)) : d.knobs);   // a game may name its knobs by its settings (v0.6.2)
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch (e) { saved = {}; }
  const params = {};               // idx -> current settings
  function paramsOf(d) {
    if (params[d.idx]) return params[d.idx];
    const o = {}, s = saved[d.idx] || {};
    for (const p of allParams(d)) {
      const v = s[p.k];
      o[p.k] = typeof v === 'number' ? (p.type === 'choice' ? v : clamp(v, p.min, p.max)) : p.def;
    }
    return (params[d.idx] = o);
  }
  let saveT = 0;
  function saveParams() {
    clearTimeout(saveT);
    saveT = setTimeout(() => { for (const k in params) saved[k] = params[k]; localStorage.setItem(STORE, JSON.stringify(saved)); }, 300);
  }

  // ---------------- feel: what each knob should feel, sent when it changes ----------------
  const ZERO = { k: 0, x0: 0, v0: 0, c: 0, f: 0, lo: null, hi: null, wk: 0.8, bias: 0, det: 0, detA: 0, detS: 0,
                 tap: 0, tapA: 0, tapS: 80, tapD: 1, bz: 0, bzA: 0, bzHz: 60, bzMs: 0, rum: 0, rumHz: 60 };
  const sent = { A: Object.assign({}, ZERO), B: Object.assign({}, ZERO) };
  const ev = { A: { tap: 0, tapA: 0, tapS: 80, tapD: 1, bz: 0, bzA: 0, bzHz: 60, bzMs: 0 },
               B: { tap: 0, tapA: 0, tapS: 80, tapD: 1, bz: 0, bzA: 0, bzHz: 60, bzMs: 0 } };
  let urgent = false, lastLive = 0;
  const round = v => (v === null || v === undefined ? v : Math.abs(v) >= 100 ? Math.round(v * 10) / 10 : Math.round(v * 1e4) / 1e4);
  function tap(knob, amp, sharp, dir) {
    const e = ev[knob];
    e.tap = (e.tap + 1) % 1e6; e.tapA = clamp(amp, 0, 1); e.tapS = sharp === undefined ? 80 : sharp; e.tapD = dir < 0 ? -1 : 1;
    urgent = true;
  }
  function buzz(knob, amp, hz, ms) {
    const e = ev[knob];
    e.bz = (e.bz + 1) % 1e6; e.bzA = clamp(amp, 0, 0.3); e.bzHz = hz || 60; e.bzMs = ms || 300;
    urgent = true;
  }
  // game knob -> physical knob: which one (swap) and which way round (reverse)
  function mapping() {
    const P = cur ? paramsOf(cur) : {};
    return { sw: !!P.swap, sA: P.revA ? -1 : 1, sB: P.revB ? -1 : 1 };
  }
  function flip(f, sg) {                          // a feel seen from a knob turned the other way round
    if (sg > 0) return f;
    const o = Object.assign({}, f);
    o.x0 = -f.x0; o.v0 = -f.v0; o.bias = -f.bias; o.tapD = -f.tapD;
    o.lo = f.hi === null || f.hi === undefined ? null : -f.hi;
    o.hi = f.lo === null || f.lo === undefined ? null : -f.lo;
    return o;
  }
  function sendFeel(fA, fB, force) {
    const msg = { cmd: 'game' }, now = performance.now(), M = mapping();
    const gameWant = { A: flip(Object.assign({}, ZERO, fA || {}, ev.A), M.sA), B: flip(Object.assign({}, ZERO, fB || {}, ev.B), M.sB) };
    const phys = M.sw ? { A: gameWant.B, B: gameWant.A } : gameWant;
    let any = false;
    for (const K of ['A', 'B']) {
      const want = phys[K], d = {};
      let ch = false;
      for (const k in want) { const v = round(want[k]); if (force || v !== sent[K][k]) { d[k] = v; ch = true; } }
      if (ch) { msg[K] = d; any = true; }
    }
    if (force) msg.reset = true;
    if (!any && !force) return;
    pair.setGame(msg);                                     // the simulator's Pair (harmless when live)
    if (bridge.active() && (force || urgent || now - lastLive > 25)) {   // live: at most 40 a second, taps at once
      bridge.send(msg);
      lastLive = now; urgent = false;
      for (const K of ['A', 'B']) if (msg[K]) Object.assign(sent[K], msg[K]);
    } else if (!bridge.active()) {
      for (const K of ['A', 'B']) if (msg[K]) Object.assign(sent[K], msg[K]);
      urgent = false;
    }
  }

  // ---------------- registry and menu ----------------
  const HKG = window.HKG = {
    register(d) { defs[d.idx] = d; if (d.icon) H.ICONS['game' + d.idx] = d.icon; },
    tap, buzz, clamp, lerp, d2r, r2d, TAU, toRpm, COL,
  };
  let cur = null, curIdx = -1, state = null, lastT = 0, wasGame = false;
  function start(idx) {
    const d = defs[idx];
    cur = d || null; curIdx = idx;
    if (!d) { state = null; return; }
    for (const K of ['A', 'B']) Object.assign(ev[K], { tapA: 0, bzA: 0 });
    state = d.create(paramsOf(d), io());
    sendFeel(null, null, true);
  }
  HKG.peek = () => state;          // read-only look at the running game (for checks from the browser console)
  GAME.desc = i => (defs[i] && defs[i].desc) || '';
  GAME.onSelect = i => { if (i !== curIdx || !wasGame) start(i); };
  GAME.panel = (host, i) => {
    const d = defs[i];
    if (!d) return;
    const P = paramsOf(d);
    const knobs = document.createElement('div'); knobs.className = 'note game-knobs';
    const showKnobs = () => {
      const kn = knobsOf(d), sw = !!P.swap, l = sw ? kn[1] : kn[0], r = sw ? kn[0] : kn[1];
      knobs.innerHTML = `<b style="color:${COL.teal}">Knob A</b>: ${l}${(sw ? P.revB : P.revA) ? ' (reversed)' : ''} &nbsp;·&nbsp; <b style="color:${COL.violet}">Knob B</b>: ${r}${(sw ? P.revA : P.revB) ? ' (reversed)' : ''}`;
    };
    showKnobs();
    host.appendChild(knobs);
    const ranges = {};
    for (const p of allParams(d)) {
      H.buildParam(host, p, P, () => { saveParams(); showKnobs(); if (p.restart) start(i); else if (d.onParam && state) d.onParam(state, P, p.k); });
      const r = host.lastElementChild && host.lastElementChild.querySelector('input[type=range]'); if (r) ranges[p.k] = r;
    }
    const acts = document.createElement('div'); acts.className = 'mode-actions';
    const btn = (label, fn, cls) => { const b = document.createElement('button'); b.className = 'btn ' + (cls || 'btn-ghost'); b.textContent = label; b.onclick = fn; acts.appendChild(b); };
    btn('New game', () => { start(i); H.flash(d.name + ': new game'); }, 'btn-set');
    // 6 Dec v0.6.3 (psionic001: "the new landscape button freaks out the system until I hit new game"): an action that asks
    // for a restart (New landscape / wire shape / road / canyon) now starts a clean game ONCE; before, the game's own
    // restart flag was never cleared, so it rebuilt itself every frame.
    for (const a of d.actions || []) btn(a.label, () => { if (!state) return; a.fn(state, P, io()); if (!state.restart) return;
      for (const k in ranges) if (+ranges[k].value !== P[k]) { ranges[k].value = P[k]; ranges[k].dispatchEvent(new Event('input')); }   // slider shows the new number (and restarts)
      if (state.restart) { saveParams(); start(i); } });
    host.appendChild(acts);
  };

  // ---------------- per-frame io for the games ----------------
  const physA = () => (ctl.theta || 0) - (ctl.zero || 0), physB = () => (ctl2.theta || 0) - (ctl2.zero || 0);
  function io() {
    const live = ctl.state === 'active' && ctl2.state === 'active', M = mapping();
    const pa = M.sw ? physB() : physA(), pb = M.sw ? physA() : physB(), wa = M.sw ? ctl2.w || 0 : ctl.w || 0, wb = M.sw ? ctl.w || 0 : ctl2.w || 0;
    return { a: M.sA * pa, b: M.sB * pb, wa: M.sA * wa, wb: M.sB * wb,
             live, armed: ctl.state === 'waiting' || ctl.state === 'active', P: cur ? paramsOf(cur) : {},
             tap, buzz, now: performance.now() / 1000 };
  }

  // knob widgets: bottom corners of the play area; the mouse turns them in the simulator
  const KR = 30;
  GAME.knobCentre = (k, w, h) => [k ? w - KR - 16 : KR + 16, h - KR - 14];
  function knobWidget(g, x, y, ang, name, label, col, st) {
    g.save();
    g.globalAlpha = 0.92;
    g.fillStyle = 'rgba(8,12,26,.78)'; g.beginPath(); g.arc(x, y, KR + 6, 0, TAU); g.fill();
    const grd = g.createRadialGradient(x - 6, y - 8, 4, x, y, KR);
    grd.addColorStop(0, '#2a3866'); grd.addColorStop(1, '#0d1430');
    g.fillStyle = grd; g.beginPath(); g.arc(x, y, KR, 0, TAU); g.fill();
    g.strokeStyle = col; g.lineWidth = 2; g.stroke();
    const px = x + Math.sin(ang) * (KR - 6), py = y - Math.cos(ang) * (KR - 6);
    g.strokeStyle = col; g.lineWidth = 3; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x + Math.sin(ang) * 6, y - Math.cos(ang) * 6); g.lineTo(px, py); g.stroke();
    g.fillStyle = col; g.font = '800 13px Segoe UI'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(name, x, y + 1);
    g.fillStyle = '#c8d3ee'; g.font = '600 11px Segoe UI';
    const right = name === 'B';
    g.textAlign = right ? 'right' : 'left';
    g.fillText(label, right ? x - KR - 12 : x + KR + 12, y - 6);
    g.fillStyle = st === 'active' ? COL.green : st === 'waiting' ? COL.amber : COL.dim;
    g.fillText(st === 'active' ? 'feel on' : st === 'waiting' ? 'turn to start' : 'no torque', right ? x - KR - 12 : x + KR + 12, y + 9);
    g.restore();
  }
  HKG.text = (g, t, x, y, size, col, align, weight) => {
    g.fillStyle = col || '#e6ecf8'; g.font = `${weight || 700} ${size || 14}px Segoe UI`;
    g.textAlign = align || 'center'; g.textBaseline = 'middle'; g.fillText(t, x, y);
  };
  HKG.panel = (g, x, y, w, h, r) => {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  };
  HKG.banner = (g, rect, title, sub, col) => {
    const w = Math.min(rect.w - 40, 460), x = rect.x + (rect.w - w) / 2, y = rect.y + rect.h * 0.34;
    g.fillStyle = 'rgba(6,10,24,.86)'; HKG.panel(g, x, y, w, sub ? 84 : 56, 14); g.fill();
    g.strokeStyle = col || COL.teal; g.lineWidth = 2; g.stroke();
    HKG.text(g, title, x + w / 2, y + 28, 24, col || COL.teal, 'center', 800);
    if (sub) HKG.text(g, sub, x + w / 2, y + 60, 13, '#c8d3ee', 'center', 600);
  };
  // seeded random (repeatable layouts)
  HKG.rng = seed => { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1e9) / 1e9; }; };

  GAME.draw = (g, w, h) => {
    const idx = ctl.params.pair.game;
    // (also when the page opened on a game and drew it before that game's file had loaded)
    if (!wasGame || idx !== curIdx || (!cur && defs[idx])) start(idx);
    wasGame = true;
    const now = performance.now();
    const dt = clamp((now - (lastT || now)) / 1000, 0, 0.05); lastT = now;
    const x = io();
    const rect = { x: 0, y: 0, w, h };
    if (cur && state) {
      try {
        cur.step(state, dt, x);
        g.save(); cur.draw(g, rect, state, x); g.restore();
        sendFeel(...cur.feel(state, x));
      } catch (e) {
        console.error(e);
        HKG.text(g, 'Game error: ' + e.message, w / 2, 30, 13, COL.red);
      }
    } else HKG.text(g, 'This game is not built yet', w / 2, h / 2, 16, COL.dim);
    const kA = GAME.knobCentre(0, w, h), kB = GAME.knobCentre(1, w, h), lab = cur ? knobsOf(cur) : ['', ''], sw = mapping().sw;
    knobWidget(g, kA[0], kA[1], physA(), 'A', sw ? lab[1] : lab[0], COL.teal, ctl.state);   // the physical knobs
    knobWidget(g, kB[0], kB[1], physB(), 'B', sw ? lab[0] : lab[1], COL.violet, ctl2.state);
  };

  // leaving the games: both knobs back to no feel
  setInterval(() => {
    if (wasGame && !H.isGame()) { wasGame = false; curIdx = -1; sendFeel(null, null, true); }
  }, 100);

  window.addEventListener('DOMContentLoaded', () => {
    GAME.items = GAME_NAMES.map((n, i) => ({ idx: i, name: n, sub: defs[i] ? defs[i].sub : 'coming soon' })).filter(it => defs[it.idx]);
    H.buildGamesMenu();
  });
})();
