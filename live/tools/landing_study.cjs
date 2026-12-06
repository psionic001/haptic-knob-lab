// 3 Dec (psionic001: Flywheel -> Menu List / Bungee, Flywheel -> Gear Backlash -> Bungee "fully unwind"; "landing on
// every menu item, it always just finds the reset point and doesn't do multiple wind return to zero").
// Simulator check: wind the knob several turns, land on every mode, let go. Run: node live/tools/landing_study.cjs
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'engine.js'), 'utf8');
const HK = new Function(src + '; return HK;')();
const { C, Controller, SimMotor, d2r, r2d, toRpm } = HK;
const spec = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'modes.json'), 'utf8'));
let fails = 0;
const check = (ok, what) => { console.log((ok ? '  ok   ' : '  FAIL ') + what); if (!ok) fails++; };
function rig() {
  const c = new Controller(), m = new SimMotor(); m.setGrip(2); c.capPct = 50; let u = 0;
  const step = () => { const t = m.delay(u / 1000 * C.RATED_NM); for (let s = 0; s < 10; s++) m.step(C.DT / 10, t); u = c.tick(m.counts()); };
  const run = (secs, fn) => { for (let i = 0; i < Math.round(secs / C.DT); i++) { if (fn) fn(); step(); } };
  const turn = (deg, secs) => { const from = m.hand.held ? m.hand.target : m.theta; m.hand.held = true; let x = 0;
    run(secs, () => { x += C.DT; m.hand.target = from + d2r(deg) * Math.min(1, x / secs); m.hand.targetW = d2r(deg) / secs; }); m.hand.targetW = 0; };
  return { c, m, run, turn };
}
// land on `chain` (list of modes, the last one is judged) after winding `wind` degrees in `from`
function land(from, wind, chain) {
  const r = rig(); r.c.setMode(from); r.c.setZero(); r.c.enable();
  r.run(0.2); r.turn(5, 0.1); r.turn(wind, 4); r.m.hand.held = false; r.run(1.0);
  for (const id of chain) { r.c.setMode(id); r.run(0.3); r.turn(3, 0.15); r.m.hand.held = false; r.run(id === chain[chain.length - 1] ? 0 : 1.0); }
  // speed is judged on the way back (st.homeSlow); after the hand-over a stiff lock at 50 % cap rings in the
  // simulator (Spring, Learn PID, Radio do this on the old engine too: a simulator artefact, not the landing)
  // (sustained speed: over 50 ms windows, so the 10 ms lurch as the test hand lets go is not counted)
  const a0 = r.m.theta; let maxW = 0, maxMove = 0, n = 0, wa = r.m.theta, slow = true;
  r.run(8, () => { slow = slow && r.c.st.homeSlow;
                   if (++n % Math.round(0.05 / C.DT) === 0) {
                     if (slow) maxW = Math.max(maxW, Math.abs(r2d(r.m.theta - wa)) / 360 / 0.05 * 60);
                     wa = r.m.theta; slow = true;
                   }
                   maxMove = Math.max(maxMove, Math.abs(r2d(r.m.theta - a0))); });
  return { maxW, maxMove, rest: r2d(r.c.theta - r.c.zero) };
}
const ids = spec.modes.map(m => m.id).filter(id => id !== 'pair');
for (const [from, wind] of [['flywheel', 5 * 360 + 130], ['nonnewt', -(4 * 360 + 100)]]) {
  for (const id of ids) {
    if (id === from) continue;
    const o = land(from, wind, [id]);
    // never whole turns back; the speed stays at hand speeds (Flywheel/Drone/Radio may drift, still under 185 deg)
    // v0.5.0: the Clock runs by itself, 6 deg a second for the 8 s judged, after at most a half-turn catch-up
    check(o.maxMove < 185 + (id === 'clock' ? 6 * 8 + 5 : 0) && o.maxW < 38,
      `${from} ${wind} deg -> ${id}: moves ${o.maxMove.toFixed(0)} deg, return up to ${o.maxW.toFixed(0)} rpm, rests at ${o.rest.toFixed(0)} deg`);
  }
}
for (const chain of [['backlash', 'bungee'], ['backlash', 'menu'], ['radio', 'spring'], ['backlash', 'endstop']]) {
  const o = land('flywheel', 6 * 360 + 200, chain);
  check(o.maxMove < 185 && o.maxW < 38,
    `flywheel 6 turns -> ${chain.join(' -> ')}: moves ${o.maxMove.toFixed(0)} deg, return up to ${o.maxW.toFixed(0)} rpm, rests at ${o.rest.toFixed(0)} deg`);
}
// 3 Dec (psionic001: "If I wind up spring before enable, then click enable it unwinds violently"): wind with the
// drive OFF, then ENABLE
for (const [id, wind] of [['spring', 3 * 360 + 150], ['spring', -(5 * 360 + 40)], ['pid', 4 * 360 + 90],
                          ['bungee', 3 * 360 + 120], ['endstop', -(2 * 360 + 130)], ['menu', 6 * 360 + 20]]) {
  const r = rig(); r.c.setMode(id); r.c.setZero();
  r.run(0.2); r.turn(wind, 4); r.m.hand.held = false; r.run(0.5);        // disabled: the hand winds it freely
  r.c.enable(); r.run(0.3); r.turn(3, 0.15); r.m.hand.held = false;
  const a0 = r.m.theta; let maxW = 0, maxMove = 0, n = 0, wa = r.m.theta, slow = true;
  r.run(8, () => { slow = slow && r.c.st.homeSlow;
                   if (++n % Math.round(0.05 / C.DT) === 0) {
                     if (slow) maxW = Math.max(maxW, Math.abs(r2d(r.m.theta - wa)) / 360 / 0.05 * 60);
                     wa = r.m.theta; slow = true;
                   }
                   maxMove = Math.max(maxMove, Math.abs(r2d(r.m.theta - a0))); });
  check(maxMove < 185 && maxW < 38, `${id} wound ${wind} deg with the drive off, then ENABLE: moves ${maxMove.toFixed(0)} deg, ` +
        `return up to ${maxW.toFixed(0)} rpm, rests at ${r2d(r.c.theta - r.c.zero).toFixed(0)} deg`);
}
console.log(fails ? `\n${fails} FAILED` : '\nALL PASS'); process.exit(fails ? 1 : 0);
