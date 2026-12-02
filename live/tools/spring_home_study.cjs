// 3 Dec (psionic001: from Non-Newtonian, Spring "rewinds... Spring should never do multiple turns to get to start
// position, it should slowly turn to set at zero"). Simulator check. Run: node tools/spring_home_study.cjs
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'engine.js'), 'utf8');
const HK = new Function(src + '; return HK;')();
const { C, Controller, SimMotor, d2r, r2d, toRpm } = HK;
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
for (const [extraDeg, label] of [[5 * 360 + 120, '5 turns + 120 deg'], [3 * 360 - 100, '3 turns - 100 deg'],
                                 [4 * 360 + 170, '4 turns + 170 deg'], [90, '90 deg']]) {
  const r = rig(); r.c.setMode('nonnewt'); r.c.setZero(); r.c.enable();
  r.run(0.2); r.turn(5, 0.1); r.turn(extraDeg, 4); r.m.hand.held = false; r.run(1.0);
  const a0 = r.m.theta;
  r.c.setMode('spring');                                   // switched while switched on, as on the bench
  r.run(0.3); r.turn(3, 0.15); r.m.hand.held = false;
  let maxSlow = 0, reached = false;
  r.run(10, () => { if (r.c.st.homeSlow) maxSlow = Math.max(maxSlow, Math.abs(toRpm(r.m.w)));
                    if (Math.abs(r2d(r.c.theta - r.c.zero)) < 3) reached = true; });
  const back = Math.abs(r2d(r.m.theta - a0));
  check(back < 185 && reached && maxSlow < 38,
        `Non-Newtonian ${label}, then Spring: turns back ${back.toFixed(0)} deg (never whole turns), reaches zero: ${reached}, ` +
        `return speed up to ${maxSlow.toFixed(0)} rpm (target 30, was up to 120)`);
}
console.log(fails ? `\n${fails} FAILED` : '\nALL PASS'); process.exit(fails ? 1 : 0);
