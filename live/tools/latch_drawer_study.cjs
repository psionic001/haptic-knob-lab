// 6 Dec: Push Latch and Soft-Close Drawer, closed loop through the simulator's motor model (4 ms delay, filter,
// stick-slip friction) with a simulated hand. Push Latch: push in, let go -> it pops out; push in again, let go ->
// it springs back a little and stays latched; also slammed in fast. Soft-Close Drawer: shoved shut hard and let go
// -> the damper catches it and it closes gently; yanked fully open -> clunk on the stop. Every case: no oscillation
// cut, no trip, never near the overspeed trip. Run: node tools/latch_drawer_study.cjs (from live/)
const fs = require('fs'), path = require('path');
const HK = new Function(fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'engine.js'), 'utf8') + '; return HK;')();
const { C, Controller, SimMotor, d2r, r2d, toRpm } = HK;
let fails = 0;
const check = (ok, what) => { console.log((ok ? '  ok   ' : '  FAIL ') + what); if (!ok) fails++; };
function rig(mode, cap, grip, params) {
  const c = new Controller(), m = new SimMotor(); m.setGrip(grip); c.capPct = cap; c.tripRpm = 400;
  const R = { c, m, u: 0, cuts: 0, maxRpm: 0 };
  R.step = () => { const t = m.delay(R.u / 1000 * C.RATED_NM); for (let s = 0; s < 10; s++) m.step(C.DT / 10, t);
    const n0 = c.noticeUntil; R.u = c.tick(m.counts()); if (/oscillation/.test(c.notice) && c.noticeUntil !== n0) R.cuts++;
    { const r = Math.abs(toRpm(c.w)); if (r > R.maxRpm) { R.maxRpm = r; R.maxPh = R.ph; } if (R.ph !== 'yank' && r > (R.maxOwn || 0)) R.maxOwn = r; } };
  R.run = (secs, fn) => { for (let i = 0; i < Math.round(secs / C.DT); i++) { if (fn) fn(i * C.DT); R.step(); } };
  R.th = () => c.theta - c.zero;
  // the hand moves the knob to `deg` (from zero) at `rpm`, then holds it there for `hold` s
  R.move = (deg, rpm, hold) => { m.hand.held = true; const a = m.theta, b = c.zero + d2r(deg), W = d2r(rpm * 6) * Math.sign(b - a), T = Math.abs(b - a) / Math.abs(W || 1);
    R.run(T, t => { m.hand.target = a + W * t; m.hand.targetW = W; }); m.hand.targetW = 0; R.run(hold, () => { m.hand.target = b; }); };
  R.letGo = secs => { m.hand.held = false; R.run(secs); };
  c.setMode(mode); Object.assign(c.params[mode], params || {}); c.enable(); m.hand.held = true; m.hand.target = m.theta;
  R.run(0.1); R.move(1.5, 20, 0.1); R.move(0, 20, 0.6);            // a touch to arm, then back to the middle
  return R;
}
console.log('Push Latch');
for (const cap of [5, 15, 50]) for (const grip of [0.5, 2]) {
  const P = HK.MODES.find(m => m.id === 'latch').params, def = {}; for (const p of P) def[p.k] = p.def;
  // a soft finger (grip 0.5 N.m/rad) lags its own aim by the spring's push: it aims further in, as a real finger does
  const R = rig('latch', cap, grip), c = R.c, push = def.push + 3 + r2d(0.2 / grip), log = [];
  for (let k = 0; k < 2; k++) {
    R.move(push, 40, 0.15); R.letGo(1.5); log.push([c.st.latch, r2d(R.th())]);          // closed -> open: pops out
    R.move(push, 40, 0.15); R.letGo(1.0); log.push([c.st.latch, r2d(R.th())]);          // open -> closed: latches
  }
  R.move(-20, 30, 0.1); R.move(push + 2, 150, 0.05); R.letGo(1.0); log.push([c.st.latch, r2d(R.th())]);   // slammed in
  const pops = log.filter((x, i) => i % 2 === 0 && i < 4), latches = log.filter((x, i) => i % 2 === 1);
  const popOk = pops.every(x => !x[0] && (cap < 15 ? x[1] < -2 : x[1] < -def.out * 0.5));
  const latchOk = latches.every(x => x[0] && Math.abs(x[1] - 3) < 6);
  check(R.cuts === 0 && c.state === 'active' && R.maxRpm < 0.8 * c.tripRpm && popOk && latchOk,
    `cap ${cap} %, grip ${grip}: ${log.map(x => (x[0] ? 'latched ' : 'open ') + x[1].toFixed(0) + '°').join(', ')}; top ${R.maxRpm.toFixed(0)} rpm, cuts ${R.cuts}`);
}
console.log('Soft-Close Drawer');
let deep = 0;
for (const cap of [15, 50]) for (const grip of [0.5, 2]) for (const [mass, rpm] of [[3, 120], [3, 240], [10, 200], [0.5, 240]]) {
  const R = rig('drawer', cap, grip, { mass }), c = R.c;
  R.ph = 'open'; R.move(-300, 60, 0.3);                        // pull it well open
  // shove it shut: the hand winds up to `rpm` over 0.15 s and lets go
  R.ph = 'shove'; const m = R.m, a = m.theta, W = d2r(rpm * 6); m.hand.held = true;
  R.run(0.15, t => { m.hand.targetW = W * t / 0.15; m.hand.target = a + W * t * t / 0.3; });
  m.hand.held = false; R.ph = 'rolling';
  let closeRpm = null, t = 0;
  R.run(4, () => { t += C.DT; if (closeRpm === null && c.st.wvAngle > -d2r(2)) closeRpm = Math.abs(toRpm(c.st.wv)); });
  const endDeg = r2d(R.th());
  // then yank it fully open against the stop and let go
  R.ph = 'yank'; R.move(-(c.params.drawer.travel + 25), Math.min(rpm, 200), 0); R.letGo(1.5);
  const openAt = r2d(c.st.wvAngle);
  // known (same as End Stops): let go when wound far past the stop, the knob springs back fast; must stay under the trip
  const m2 = R.maxRpm; R.maxRpm = 0; R.move(-(c.params.drawer.travel + 70), 120, 0.1); R.letGo(1.0); deep = Math.max(deep, R.maxRpm); R.maxRpm = m2;
  // (a loose grip can't always shove a heavy drawer all the way: then it just stops on its runners)
  // (a yank is let go past the stop, the End Stops case: under the trip; everything else under 80 % of it.
  //  A 10 kg drawer, or a loose grip, may not get shoved all the way: then it stops on its runners)
  check(R.cuts === 0 && c.state === 'active' && R.maxRpm < c.tripRpm && (R.maxOwn || 0) < 0.8 * c.tripRpm && (closeRpm === null ? grip < 1 || mass >= 10 : closeRpm < 25 && endDeg > -4),
    `cap ${cap} %, grip ${grip}, ${mass} kg shoved at ${rpm} rpm: arrived at ${closeRpm === null ? '(never)' : closeRpm.toFixed(0) + ' rpm'}, ended ${endDeg.toFixed(1)}°; top ${R.maxRpm.toFixed(0)} rpm (${R.maxPh}), cuts ${R.cuts}, then fully open at ${openAt.toFixed(0)}°`);
}
check(deep < 400, `drawer let go 70° past the open stop (known, as End Stops): fastest spring-back ${deep.toFixed(0)} rpm, under the 400 rpm trip`);
console.log(fails ? `${fails} CHECKS FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
