// 5 Dec: the flap is a one-sided rubber blade (it only pushes pegs back out; a peg may stop resting on it).
// 5 Dec (psionic001: "a sectored chocolate wheel ... with a flipper at the top ... a flexible rubber flipper").
// Simulator check (measured 4 ms delay, stick-slip friction): flick it and let go; it coasts, every peg slaps past
// the flipper, it slows, the flipper catches the last peg (sometimes rocking it back), and it settles IN a sector,
// never balanced on the flipper. Nothing trips. Run: node tools/choc_study.cjs (from live/)
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'engine.js'), 'utf8');
const HK = new Function(src.replace('st.wv += C.DT * (-dz - fr - dmp + Tf) / Jv;', 'st._tf = Tf; st._tu = st.flipU; st.wv += C.DT * (-dz - fr - dmp + Tf) / Jv;') + '; return HK;')();
const { C, Controller, SimMotor, TAU, d2r, r2d, toRpm } = HK;
let fails = 0;
const check = (ok, what) => { console.log((ok ? '  ok   ' : '  FAIL ') + what); if (!ok) fails++; };

let rockBacks = 0;
const wins = new Set();
for (const cap of [5, 15, 50]) {
  for (const [rpm, n] of [[60, 9], [120, 9], [200, 9], [150, 12], [100, 6]]) {
    const c = new Controller(), m = new SimMotor(); m.setGrip(2); c.capPct = cap; c.tripRpm = 400; let u = 0;
    let slaps = 0, cuts = 0, maxRpm = 0;
    const step = () => {
      const t = m.delay(u / 1000 * C.RATED_NM); for (let s = 0; s < 10; s++) m.step(C.DT / 10, t);
      const n0 = c.noticeUntil, p0 = c.st.pulseLeft; u = c.tick(m.counts());
      if (/oscillation/.test(c.notice) && c.noticeUntil !== n0) cuts++;
      if (c.st.pulseLeft > 0 && !(p0 > 0)) slaps++;
      maxRpm = Math.max(maxRpm, Math.abs(toRpm(c.w)));
    };
    const run = (secs, fn) => { for (let i = 0; i < Math.round(secs / C.DT); i++) { if (fn) fn(i * C.DT); step(); } };
    c.setMode('choc'); c.params.choc.n = n; c.enable(); run(0.2);
    // a flick: the hand spins the knob up to `rpm` over 0.25 s, then lets go
    const from = m.theta, W = d2r(rpm * 6); m.hand.held = true;
    run(0.25, x => { m.hand.targetW = W * x / 0.25; m.hand.target = from + W * x * x / 0.5; });
    m.hand.held = false;
    let t = 0, stopT = null, dirFlips = 0, lastSign = Math.sign(c.st.wv), maxPush = 0, pulls = 0;
    run(40, () => { t += C.DT;
      const sg = Math.sign(c.st.wv); if (sg && lastSign && sg !== lastSign) dirFlips++; if (sg) lastSign = sg;
      if (stopT === null && Math.abs(toRpm(c.st.wv)) < 0.5 && t > 0.5) stopT = t;
      // 5 Dec: the flap only pushes a peg back out (never pulls it in, never flicks it on)
      const ux = c.st._tu || 0, Tf = c.st._tf || 0;
      maxPush = Math.max(maxPush, Math.abs(Tf)); if (Tf * ux > 1e-12) pulls++; });
    if (dirFlips) rockBacks++;
    const S = TAU / n, uu = c.st.wvAngle - S * Math.round(c.st.wvAngle / S), fs = c.st.flipS;
    const win = Math.floor((((((fs ? uu + fs * 1e-3 : 0) - c.st.wvAngle) % TAU) + TAU) % TAU) / S) % n + 1; wins.add(win);
    const turns = (c.st.wvAngle - (from - c.zero)) / TAU;
    check(cuts === 0 && c.state === 'active' && stopT !== null && (fs ? fs * uu >= 0 && Math.abs(uu) < d2r(C.CHOC_FLIP_DEG) : true) && slaps > 0 && maxPush <= 0.6 * C.CHOC_FLIP_NM + 1e-9 && pulls === 0 && maxRpm < 0.8 * c.tripRpm,
      `cap ${cap} %, ${n} sectors, flicked to ${rpm} rpm: ${turns.toFixed(1)} turns, ${slaps} slaps, stopped after ${stopT && stopT.toFixed(1)} s ` +
      `on sector ${win} (peg ${r2d(uu).toFixed(1)} deg from the flap, ${fs ? 'resting on it' : 'clear'})${dirFlips ? ', rocked back' : ''}, top ${maxRpm.toFixed(0)} rpm, cuts ${cuts}`);
  }
}
// grabbing a spinning wheel stops it, and the held wheel doesn't keep bouncing on the knob (loose and firm grip)
for (const cap of [15, 50]) for (const grip of [0.5, 2]) {
  const c = new Controller(), m = new SimMotor(); m.setGrip(grip); c.capPct = cap; c.tripRpm = 400; let u = 0, cuts = 0;
  const step = () => { const t = m.delay(u / 1000 * C.RATED_NM); for (let s = 0; s < 10; s++) m.step(C.DT / 10, t);
    const n0 = c.noticeUntil; u = c.tick(m.counts()); if (/oscillation/.test(c.notice) && c.noticeUntil !== n0) cuts++; };
  const run = (secs, fn) => { for (let i = 0; i < Math.round(secs / C.DT); i++) { if (fn) fn(); step(); } };
  c.setMode('choc'); c.enable(); run(0.2);
  const from = m.theta, W = d2r(1200); let x = 0; m.hand.held = true;
  run(0.25, () => { x += C.DT; m.hand.targetW = W * x / 0.25; m.hand.target = from + W * x * x / 0.5; });
  m.hand.held = false; run(0.5); const was = toRpm(c.st.wv);
  const g = m.theta; m.hand.held = true; m.hand.targetW = 0; let t = 0, stopT = null, bounce = 0;
  run(3, () => { t += C.DT; m.hand.target = g; if (stopT === null && t > 0.05 && Math.abs(toRpm(c.st.wv)) < 2) stopT = t;
    if (t > 1.5) bounce = Math.max(bounce, Math.abs(toRpm(c.st.wv))); });   // (a loose grip lets the heavy wheel sway once)
  check(cuts === 0 && c.state === 'active' && stopT !== null && stopT < 0.5 && bounce < 10,
    `cap ${cap} %, grip ${grip}: grabbed at ${was.toFixed(0)} rpm, stopped in ${stopT && stopT.toFixed(2)} s, then wheel within ${bounce.toFixed(1)} rpm while held`);
}
check(rockBacks > 0, `the flipper rocked the last peg back in ${rockBacks} of 15 spins`);
check(wins.size > 2, `different spins land on different sectors (${[...wins].join(', ')})`);
console.log(fails ? `\n${fails} FAILED` : '\nALL PASS');
process.exit(fails ? 1 : 0);
