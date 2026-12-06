// v0.6.0 Games study (5 Dec 2026): every game, closed loop, through the real 1 kHz engine (Pair kind 5) and the
// simulator's motor model (4 ms delay, filter, stick-slip friction), with a simulated hand on each knob.
// The game runs at 60 frames a second exactly as on the screen (games/core.js semantics: its feel parts plus the
// tap/buzz counters). Checks per game, per grip, per cap: no oscillation cut, no trip or stop, the knobs never
// faster than the overspeed trip, and the feel actually reached the motor (some torque was made).
// Also: a hand LETTING GO of each knob for a while (bow string, catapult spring, released steering wheel...).
// Run: node tools/games_study.cjs   (from live/). Exit code 1 if any check fails.
const fs = require('fs'), path = require('path');
const APP = path.join(__dirname, '..', '..', 'app');
const HK = new Function(fs.readFileSync(path.join(APP, 'engine.js'), 'utf8') + '; return HK;')();
const { C, Controller, SimMotor, Pair, TAU, d2r, r2d, toRpm } = HK;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ---- a minimal HKG like games/core.js ----
const defs = {};
const ev = { A: {}, B: {} };
const ZERO = { k: 0, x0: 0, v0: 0, c: 0, f: 0, lo: null, hi: null, wk: 0.8, bias: 0, det: 0, detA: 0, detS: 0,
               tap: 0, tapA: 0, tapS: 80, tapD: 1, bz: 0, bzA: 0, bzHz: 60, bzMs: 0, rum: 0, rumHz: 60 };
const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {} })), set: (o, k, v) => ((o[k] = v), true) });
global.window = { devicePixelRatio: 1, HKG: {
  register: d => { defs[d.idx] = d; },
  tap(k, a, s, d) { const e = ev[k]; e.tap = ((e.tap || 0) + 1) % 1e6; e.tapA = clamp(a, 0, 1); e.tapS = s === undefined ? 80 : s; e.tapD = d < 0 ? -1 : 1; },
  buzz(k, a, h, m) { const e = ev[k]; e.bz = ((e.bz || 0) + 1) % 1e6; e.bzA = clamp(a, 0, 0.3); e.bzHz = h || 60; e.bzMs = m || 300; },
  clamp, lerp: (a, b, t) => a + (b - a) * t, d2r, r2d, TAU, toRpm, COL: {}, text() {}, panel() {}, banner() {},
  rng: seed => { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1e9) / 1e9; }; } } };
global.document = { createElement: () => ({ getContext: () => ctx }) };
for (const f of fs.readdirSync(path.join(APP, 'games')).sort((x, y) => (y[0] === '_') - (x[0] === '_') || (x < y ? -1 : 1))) if (/.js$/.test(f) && f !== 'core.js') eval(fs.readFileSync(path.join(APP, 'games', f), 'utf8'));

let fails = 0;
const check = (ok, what) => { if (!ok || process.env.VERBOSE) console.log((ok ? '  ok   ' : '  FAIL ') + what); if (!ok) fails++; };

function play(idx, cap, grip, script, secs, over) {
  const d = defs[idx], P = {};
  for (const p of d.params) P[p.k] = p.def;
  Object.assign(P, over || {});
  ev.A = {}; ev.B = {};
  const a = new Controller(), b = new Controller();
  a.mode = 'pair'; a.params.pair.kind = 5; a.params.pair.game = idx; a.capPct = cap;
  const pr = new Pair(a, b), mA = new SimMotor(), mB = new SimMotor();
  mA.setGrip(grip); mB.setGrip(grip); mA.MAX_HAND = mB.MAX_HAND = 2.5;
  let uA = 0, uB = 0, t = 0, sumT = 0;
  const log = { cuts: 0, maxRpm: 0, notes: new Set() };
  pr.setGame({ reset: true });
  a.enable();
  const io = () => ({ a: a.theta - a.zero, b: b.theta - b.zero, wa: a.w, wb: b.w, live: a.state === 'active' && b.state === 'active', armed: true, P, now: t });
  let st = null, frame = 0;
  const N = Math.round(secs / C.DT);
  for (let i = 0; i < N; i++) {
    script(t, mA, mB);
    if (i % 17 === 0) {                                     // a screen frame (~60 Hz)
      const x = io();
      if (!st) st = d.create(P, x);
      d.step(st, 17 * C.DT, x);
      const f = d.feel(st, x), msg = { cmd: 'game' };
      for (const [K, ff] of [['A', f[0]], ['B', f[1]]]) msg[K] = Object.assign({}, ZERO, ff || {}, ev[K]);
      pr.setGame(msg); frame++;
    }
    const tA = mA.delay(uA / 1000 * C.RATED_NM), tB = mB.delay(uB / 1000 * C.RATED_NM);
    for (let s = 0; s < 10; s++) { mA.step(C.DT / 10, tA); mB.step(C.DT / 10, tB); }
    const n0 = a.notice + a.noticeUntil + b.notice + b.noticeUntil;
    [uA, uB] = pr.tick(mA.counts(), mB.counts());
    if (/oscillation/.test(a.notice + b.notice) && n0 !== a.notice + a.noticeUntil + b.notice + b.noticeUntil) log.cuts++;
    if (a.notice) log.notes.add(a.notice); if (b.notice) log.notes.add(b.notice);
    { const m = Math.max(Math.abs(toRpm(mA.w)), Math.abs(toRpm(mB.w))); if (m > log.maxRpm) { log.maxRpm = m; log.maxAt = t.toFixed(3) + (Math.abs(toRpm(mA.w)) >= m ? "A" : "B"); } }
    sumT += Math.abs(uA) + Math.abs(uB);
    if (process.env.TRACE === (over ? "x" : "") + String(idx) + '/' + cap + '/' + grip && i % (+process.env.EVERY || 100) === 0) console.log(t.toFixed(2), a.state, b.state, 'rpm', toRpm(mA.w).toFixed(0), toRpm(mB.w).toFixed(0), 'th', r2d(mA.theta).toFixed(0), r2d(mA.hand.target).toFixed(0), 'u', uA, uB, a.notice, st && st.oa !== undefined ? 'oa ' + r2d(st.oa).toFixed(0) + ' lo ' + r2d(pr.ps.gA.lo || 0).toFixed(0) + ' hi ' + r2d(pr.ps.gA.hi || 0).toFixed(0) : '');
    t += C.DT;
  }
  return { a, b, st, log, sumT, tripRpm: a.tripRpm };
}

// hand scripts: smooth wandering targets on both knobs (each game's own range), then let go of both for a while
const hand = (ampA, ampB, wA, wB, letGoAt) => (t, mA, mB) => {
  const go = t > 0.15;
  for (const [m, amp, w, ph] of [[mA, ampA, wA, 0], [mB, ampB, wB, 1.3]]) {
    if (m.hand.base === undefined) m.hand.base = 0;
    if (letGoAt && t > letGoAt[0] && t < letGoAt[1]) { m.hand.held = false; m.lost = true; continue; }
    if (m.lost) {                                       // grab it again where it is, and carry on from there
      m.lost = false; const ramp = Math.min(1, Math.max(0, (t - 0.3) / 1.5));
      m.hand.base = m.theta - (go ? d2r(4) : 0) - ramp * amp * (Math.sin(w * t + ph) - Math.sin(ph));
    }
    m.hand.held = true;
    const ramp = Math.min(1, Math.max(0, (t - 0.3) / 1.5));          // a touch to arm, then ease into the motion
    m.hand.target = m.hand.base + (go ? d2r(4) : 0) + ramp * amp * (Math.sin(w * t + ph) - Math.sin(ph));
    m.hand.targetW = ramp * amp * w * Math.cos(w * t + ph);
  }
};
const RANGES = {   // per game: [amp A deg, amp B deg, rad/s A, rad/s B]
  0: [200, 150, 0.8, 1.1], 1: [60, 30, 0.9, 1.3], 2: [120, 60, 0.7, 0.9], 3: [80, 80, 1.1, 0.8], 4: [60, 80, 0.6, 1.4],
  5: [70, 70, 1.6, 1.3], 6: [100, 40, 0.5, 0.8], 7: [20, 50, 0.7, 1.5], 8: [90, 40, 1.4, 0.5], 9: [90, 90, 2.2, 1.9],
  10: [300, 90, 1.0, 0.3], 11: [180, 180, 0.6, 0.5], 12: [150, 60, 0.9, 0.6], 13: [90, 90, 1.7, 1.2], 14: [45, 45, 1.0, 0.8], 15: [30, 30, 1.6, 1.3], 16: [30, 30, 1.6, 1.3], 17: [30, 30, 1.6, 1.3] };

for (const idx of Object.keys(defs).map(Number).sort((x, y) => x - y)) {
  const d = defs[idx], [aA, aB, wA, wB] = RANGES[idx];
  console.log(`${String(idx).padStart(2)} ${d.name}`);
  for (const cap of (process.env.CAPS || '15,50,100').split(',').map(Number)) for (const grip of [1, 2, 3]) {
    const r = play(idx, cap, grip, hand(d2r(aA), d2r(aB), wA, wB, [5, 6.5]), 8);
    const tag = `cap ${cap}% grip ${grip}`;
    check(r.log.cuts === 0, `${tag}: no oscillation cut`);
    check(r.a.state === 'active' && r.b.state === 'active', `${tag}: both knobs still active (A ${r.a.state}, B ${r.b.state}${r.log.notes.size ? ': ' + [...r.log.notes].join(' / ') : ''})`);
    check(r.log.maxRpm < 0.95 * r.tripRpm, `${tag}: fastest ${r.log.maxRpm.toFixed(0)} rpm at ${r.log.maxAt} (trip ${r.tripRpm})`);
    check(r.sumT > 0, `${tag}: the feel made torque`);
  }
}
// 6 Dec settings at their extremes: heaviest top weight on the pole, full engine power, the sketch knobs wound past the frame
for (const [idx, over, amp] of [[9, { top: 5 }, null], [9, { top: 5, two: 1 }, null], [6, { maxthr: 100 }, null], [12, { pspr: 100, pclk: 100 }, null], [12, { pspr: 0, pclk: 100 }, null], [11, { veh: 1 }, null], [0, {}, [900, 600]]]) {
  const d = defs[idx], [aA, aB, wA, wB] = RANGES[idx], [mA, mB] = amp || [aA, aB];
  console.log(`${String(idx).padStart(2)} ${d.name} ${JSON.stringify(over)}${amp ? ' wound past the frame' : ''}`);
  for (const cap of (process.env.CAPS || '15,50,100').split(',').map(Number)) for (const grip of [1, 2, 3]) {
    const r = play(idx, cap, grip, hand(d2r(mA), d2r(mB), wA, wB, [5, 6.5]), 8, over);
    const tag = `cap ${cap}% grip ${grip}`;
    check(r.log.cuts === 0, `${tag}: no oscillation cut`);
    check(r.a.state === 'active' && r.b.state === 'active', `${tag}: both knobs still active (A ${r.a.state}, B ${r.b.state}${r.log.notes.size ? ': ' + [...r.log.notes].join(' / ') : ''})`);
    check(r.log.maxRpm < 0.95 * r.tripRpm, `${tag}: fastest ${r.log.maxRpm.toFixed(0)} rpm at ${r.log.maxAt} (trip ${r.tripRpm})`);
    if (idx === 0 && amp) { const x = r.st.x, y = r.st.y; check(Math.abs(x) <= 0.5 && Math.abs(y) <= 0.5, `${tag}: stylus stays on the screen`); }
  }
}
console.log(fails ? `${fails} CHECKS FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
