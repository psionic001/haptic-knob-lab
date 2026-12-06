// v0.5.0 (psionic001, 5 Dec): Responsive modes, Clock and Metronome. Simulator check with the real motor's
// friction and 4 ms delay: hands-off it keeps time, held it pushes but never fights, released it catches up gently,
// nothing trips or oscillates. Run: node tools/responsive_study.cjs
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'engine.js'), 'utf8');
const HK = new Function(src + '; return HK;')();
const { C, Controller, SimMotor, d2r, r2d, toRpm } = HK;
let fails = 0;
const check = (ok, what) => { console.log((ok ? '  ok   ' : '  FAIL ') + what); if (!ok) fails++; };
const wrapDeg = x => x - 360 * Math.floor((x + 180) / 360);
function rig(cap) {
  const c = new Controller(), m = new SimMotor(); m.setGrip(2); c.capPct = cap; let u = 0;
  const step = () => { const t = m.delay(u / 1000 * C.RATED_NM); for (let s = 0; s < 10; s++) m.step(C.DT / 10, t); u = c.tick(m.counts()); };
  const run = (secs, fn) => { for (let i = 0; i < Math.round(secs / C.DT); i++) { if (fn) fn(); step(); } };
  const touch = () => { const from = m.theta; m.hand.held = true; run(0.1, () => { m.hand.target = from + d2r(3); }); m.hand.held = false; };
  return { c, m, run, touch };
}
const stats = (r, secs) => {
  let maxErr = 0, sumErr = 0, n = 0, maxRpm = 0, stops = 0;
  const flips0 = r.c.reversals.length;
  r.run(secs, () => {
    const e = Math.abs(wrapDeg(r2d(r.c.theta - r.c.zero - r.c.st.ftgt)));
    maxErr = Math.max(maxErr, e); sumErr += e; n++; maxRpm = Math.max(maxRpm, Math.abs(toRpm(r.c.w)));
    if (r.c.state !== 'active') stops++;
  });
  return { maxErr, meanErr: sumErr / n, maxRpm, stops };
};

for (const cap of [5, 15, 50]) {
  for (const style of [0, 1]) {
    const r = rig(cap); r.c.setMode('clock'); r.c.params.clock.style = style; r.c.setClock(12.3); r.c.enable();
    r.run(0.2); r.touch(); r.run(3);                     // settle
    const a0 = r.m.theta, s = stats(r, 10), moved = r2d(r.m.theta - a0);
    check(Math.abs(moved - 60) < 8 && s.meanErr < 3 && s.stops === 0 && s.maxRpm < 40,
      `Clock ${style ? 'sweep' : 'ticking'} cap ${cap} %: 10 s moved ${moved.toFixed(1)} deg (60 expected), ` +
      `lag mean ${s.meanErr.toFixed(2)} max ${s.maxErr.toFixed(1)} deg, top ${s.maxRpm.toFixed(0)} rpm, state ok: ${s.stops === 0}`);
  }
}
// 5 Dec (psionic001: "it simply just tries to hold at each of its positions. So if I grabbed it and advanced it, it
// would know where to return to"): held back or pushed on, the hand feels the full Power; let go, it springs back to
// the right second like Spring mode does (Spring at full stiffness let go from 30 deg peaks ~220 rpm), and nothing trips
for (const [what, push, secs] of [['held back 15 s', 0, 15], ['pushed on 30 deg', 30, 2], ['pushed back 20 deg', -20, 2]]) {
  const r = rig(50); r.c.setMode('clock'); r.c.setClock(0); r.c.enable();
  r.run(0.2); r.touch(); r.run(2);
  const at = r.m.theta, F = r.c.params.clock.power / 100 * C.RATED_NM; let maxHand = 0;
  r.m.hand.held = true; r.run(secs, () => { r.m.hand.target = at + d2r(push); maxHand = Math.max(maxHand, Math.abs(r.m.hand.torque)); });
  r.m.hand.held = false;
  let maxRpm = 0, t = 0, caught = null;
  r.run(3, () => { t += C.DT; maxRpm = Math.max(maxRpm, Math.abs(toRpm(r.c.w)));
    if (caught === null && Math.abs(wrapDeg(r2d(r.c.theta - r.c.zero - r.c.st.ftgt))) < 2) caught = t; });
  const after = stats(r, 3);
  check(maxHand > 0.85 * F && caught !== null && maxRpm < 0.8 * r.c.tripRpm && r.c.state === 'active' && after.meanErr < 2,
    `Clock ${what}: hand felt ${maxHand.toFixed(2)} of ${F.toFixed(2)} N.m; let go, back on time in ${caught && caught.toFixed(2)} s, ` +
    `peak ${maxRpm.toFixed(0)} rpm, then lag ${after.meanErr.toFixed(2)} deg, ${r.c.state}`);
}
// 5 Dec (psionic001: "fade in over say 3 seconds and start moving ... make that jump at 0.5 rev per second"): ENABLE alone
// starts the Clock, with no touch; it walks to the right second at ~30 rpm (a short ~50 rpm blip as the shaft breaks
// free of its static friction), then keeps time
for (const [cap, at] of [[5, 10], [50, 25], [50, 50]]) {
  const r = rig(cap); r.c.setMode('clock'); r.c.setClock(at); r.c.enable();   // knob at 0 s, the clock at `at` s
  let started = null, t = 0, maxRpm = 0, onTime = null;
  r.run(8, () => { t += C.DT; if (started === null && r.c.state === 'active') started = t;
    maxRpm = Math.max(maxRpm, Math.abs(toRpm(r.c.w)));
    if (onTime === null && started !== null && !r.c.st.fwalk && Math.abs(wrapDeg(r2d(r.c.theta - r.c.zero - r.c.st.ftgt))) < 2) onTime = t; });
  const s = stats(r, 3);
  check(started !== null && started < 0.05 && onTime !== null && maxRpm < 60 && s.meanErr < 2 && r.c.state === 'active',
    `Clock starts by itself at cap ${cap} %, ${at * 6} deg to go: on time after ${onTime && onTime.toFixed(1)} s, ` +
    `top ${maxRpm.toFixed(0)} rpm, then lag ${s.meanErr.toFixed(2)} deg`);
}
{ const r = rig(15); r.c.setMode('metro'); r.c.enable(); r.run(1);
  check(r.c.state === 'waiting' && Math.abs(r.c.w) < 1e-6, 'Metronome still waits for a first touch'); }
for (const [bpm, swing, cap] of [[60, 20, 10], [90, 20, 15], [200, 45, 50], [30, 5, 5]]) {
  const r = rig(cap); r.c.setMode('metro'); Object.assign(r.c.params.metro, { bpm, swing }); r.c.enable();
  r.run(0.2); r.touch(); r.run(3);
  let lo = 1e9, hi = -1e9;
  const s = stats(r, 6); r.run(4, () => { const a = r2d(r.c.theta - r.c.zero); lo = Math.min(lo, a); hi = Math.max(hi, a); });
  const A = Math.min(swing, r2d(HK.fromRpm(C.METRO_RPM) / (Math.PI * bpm / 60)));
  check(s.stops === 0 && hi - lo > 1.3 * A && hi - lo < 2.4 * A && s.maxRpm < 1.15 * C.METRO_RPM,
    `Metronome ${bpm} bpm ±${swing} deg (±${A.toFixed(0)} used) cap ${cap} %: swings ${lo.toFixed(0)}..${hi.toFixed(0)} deg, ` +
    `lag mean ${s.meanErr.toFixed(1)} deg, top ${s.maxRpm.toFixed(0)} rpm, state ok: ${s.stops === 0} ${r.c.state} ${r.c.stopReason} ${r.c.notice}`);
}
{ // a held metronome: hand feels each beat but nothing oscillates or trips
  const r = rig(50); r.c.setMode('metro'); r.c.enable(); r.run(0.2); r.touch(); r.run(1);
  const at = r.m.theta; r.m.hand.held = true; let bad = 0;
  r.run(8, () => { r.m.hand.target = at; if (r.c.state !== 'active') bad++; });
  check(bad === 0, `Metronome held still for 8 s at cap 50 %: torque stays on, no oscillation cut (${bad} ms off)`);
}
{ // 5 Dec (seen in the simulator): Clock ran the knob to ~100 deg, then Metronome at the default 5 % cap sat still
  // (the slow home drive is weaker than the shaft's friction at 5 %). Now the follow catch-up brings it in.
  const r = rig(5); r.c.setMode('clock'); r.c.setClock(15); r.c.enable(); r.run(0.2); r.touch(); r.run(4);
  r.c.setMode('metro'); r.run(0.3); r.touch();
  let lo = 1e9, hi = -1e9; r.run(6); r.run(4, () => { const a = r2d(r.c.theta - r.c.zero); lo = Math.min(lo, a); hi = Math.max(hi, a); });
  check(r.c.state === 'active' && hi - lo > 30 && Math.abs(hi + lo) < 10,
    `Clock to Metronome at cap 5 %: swings ${lo.toFixed(0)}..${hi.toFixed(0)} deg after 6 s`);
}
for (const [bpm, cap] of [[200, 50], [90, 5], [60, 100]]) { // 5 Dec: the sharpest, strongest end knock never trips anything
  const r = rig(cap); r.c.setMode('metro'); Object.assign(r.c.params.metro, { bpm, click: 100, sharp: 100 }); r.c.enable();
  r.run(0.2); r.touch(); r.run(2); const s = stats(r, 8);
  check(s.stops === 0 && r.c.state === 'active', `Metronome ${bpm} bpm, tick 100 % sharpness 100 %, cap ${cap} %: no cut-out (${r.c.state} ${r.c.stopReason || ''})`);
}
console.log(fails ? `\n${fails} FAILED` : '\nALL OK');
process.exit(fails ? 1 : 0);
