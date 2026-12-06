// v0.4.0 Two knob demo study (simulator physics: measured 4 ms delay, 112 Hz filter, stick-slip friction).
// Run: node tools/pair_study.cjs   (from live/). Exit code 1 if any check fails.
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'engine.js'), 'utf8');
const HK = new Function(src + '; return HK;')();
const { C, Controller, SimMotor, Pair, TAU, d2r, r2d, toRpm } = HK;

let fails = 0;
const check = (ok, what) => { console.log((ok ? '  ok   ' : '  FAIL ') + what); if (!ok) fails++; };

function rig(params, opts = {}) {
  const a = new Controller(), b = new Controller();
  a.mode = 'pair'; Object.assign(a.params.pair, params);
  a.capPct = opts.cap || 50;
  const pr = new Pair(a, b);
  const mA = new SimMotor(), mB = new SimMotor();
  mA.setGrip(opts.grip || 2); mB.setGrip(opts.grip || 2);
  mA.MAX_HAND = mB.MAX_HAND = 2.5;
  let uA = 0, uB = 0, t = 0;
  const log = { cuts: 0, stops: [], maxRpmB: 0, maxTB: 0 };
  const step = () => {
    const tA = mA.delay(uA / 1000 * C.RATED_NM), tB = mB.delay(uB / 1000 * C.RATED_NM);
    for (let s = 0; s < 10; s++) { mA.step(C.DT / 10, tA); mB.step(C.DT / 10, tB); }
    const n0 = a.notice + a.noticeUntil + b.notice + b.noticeUntil;
    [uA, uB] = pr.tick(mA.counts(), mB.counts());
    if (/oscillation/.test(a.notice + b.notice) && n0 !== a.notice + a.noticeUntil + b.notice + b.noticeUntil) log.cuts++;
    t += C.DT;
    log.maxRpmB = Math.max(log.maxRpmB, Math.abs(toRpm(mB.w)));
    log.maxTB = Math.max(log.maxTB, Math.abs(uB / 1000 * C.RATED_NM));
  };
  const run = (secs, fn) => { const n = Math.round(secs / C.DT); for (let i = 0; i < n; i++) { if (fn) fn(i * C.DT); step(); } };
  // hand on a knob: move its target smoothly
  const turn = (m, deg, secs) => {
    const from = m.hand.held ? m.hand.target : m.theta; m.hand.held = true;
    const to = from + d2r(deg), w = d2r(deg) / secs;
    run(secs, x => { m.hand.target = from + (to - from) * Math.min(1, x / secs); m.hand.targetW = w; });
    m.hand.targetW = 0;
  };
  const hold = (m) => { m.hand.held = true; m.hand.target = m.theta; m.hand.targetW = 0; };
  const letGo = (m) => { m.hand.held = false; };
  a.enable();
  return { a, b, pr, mA, mB, run, turn, hold, letGo, log, get t() { return t; } };
}

// ---- 1. Linked 1:1, turn A, B free: B follows
console.log('Linked shaft 1:1, hand on A only');
{
  const r = rig({ kind: 0, ratio: 1, reverse: 0, stiff: 60, slip: 30 });
  r.run(0.2); r.turn(r.mA, 5, 0.1);                  // touch arms both
  check(r.a.state === 'active' && r.b.state === 'active', 'a touch on A arms both knobs');
  r.turn(r.mA, 180, 1.5); r.run(1.0);
  const lag = r2d(r.mA.theta - r.mB.theta);
  check(Math.abs(lag) < 12, `B follows A through 180 deg (lag ${lag.toFixed(1)} deg)`);
  check(r.log.cuts === 0 && r.a.state === 'active', 'no oscillation cut');
  r.letGo(r.mA); r.run(2.0);
  const settle = Math.abs(r2d(r.mA.w)) + Math.abs(r2d(r.mB.w));
  check(settle < 1, `both settle after letting go (${settle.toFixed(2)} deg/s)`);
}

// ---- 2. Reversed
console.log('Linked shaft reversed');
{
  const r = rig({ kind: 0, ratio: 1, reverse: 1, stiff: 60, slip: 30 });
  r.run(0.2); r.turn(r.mA, 90, 1.0); r.run(1.0);
  const bDeg = r2d(r.mB.theta), aDeg = r2d(r.mA.theta);
  check(bDeg < -70, `B turns the other way (A ${aDeg.toFixed(0)}, B ${bDeg.toFixed(0)} deg)`);
}

// ---- 3. Gearbox 4:1: B turns a quarter; holding B, A feels a quarter of B's force
console.log('Gearbox 4:1');
{
  const r = rig({ kind: 0, ratio: 4, reverse: 0, stiff: 60, slip: 30 });
  r.run(0.2); r.turn(r.mA, 360, 2.0); r.run(1.0);
  const bDeg = r2d(r.mB.theta);
  check(Math.abs(bDeg - 90) < 10, `A one turn -> B ${bDeg.toFixed(1)} deg (want ~90)`);
  r.hold(r.mB); r.turn(r.mA, 60, 0.5); r.run(0.5);
  const TA = Math.abs(r.a.out), TB = Math.abs(r.b.out);
  check(TB > 3 * TA && TB > 0.1, `B held: B pushes ${TB.toFixed(2)} N.m, A feels ${TA.toFixed(2)} N.m (4x)`);
  check(TB <= r.b.capNm() + 1e-9, 'B stays under the cap');
}

// ---- 4. Tug of war: both held and pulled against each other, then one lets go
console.log('Both hands, fighting, then one lets go');
{
  const r = rig({ kind: 0, ratio: 1, reverse: 0, stiff: 100, slip: 90 });
  r.run(0.2); r.turn(r.mA, 3, 0.05); r.hold(r.mB);
  r.turn(r.mA, 40, 0.5); r.run(1.0);
  r.letGo(r.mA); r.run(1.5);
  check(r.log.cuts === 0, 'no oscillation cut at 100 % stiffness');
  check(r.log.maxRpmB < 0.8 * r.b.tripRpm, `B stays well under the overspeed trip (${r.log.maxRpmB.toFixed(0)} rpm)`);
}

// ---- 5. Slip: hold B, spin A a full turn: B never pushed beyond slip, no stored wind-up
console.log('Slip');
{
  const r = rig({ kind: 0, ratio: 1, reverse: 0, stiff: 60, slip: 30 });
  r.run(0.2); r.turn(r.mA, 3, 0.05); r.hold(r.mB);
  r.turn(r.mA, 360, 1.0);
  const e = r2d(r.pr.ps.err);
  check(Math.abs(e) <= 30.01, `twist held to the slip angle (${e.toFixed(1)} deg)`);
  r.letGo(r.mB); r.letGo(r.mA); r.run(1.5);
  check(Math.abs(r2d(r.mB.theta)) < 30 + 20, `B catches up about the slip angle, no more (B ${r2d(r.mB.theta).toFixed(0)} deg)`);
}

// ---- 6. Stop on one stops both; enable on one enables both
console.log('States');
{
  const r = rig({ kind: 0 });
  r.run(0.1);
  check(r.b.state === 'waiting', 'ENABLE on A enables B');
  r.a.stop('test stop'); r.run(0.01);
  check(r.b.state === 'stopped' && /Knob A/.test(r.b.stopReason), 'a stop on A stops B: ' + r.b.stopReason);
  r.b.enable(); r.run(0.01);
  check(r.a.state === 'waiting', 'ENABLE on B enables A');
  r.b.stop(''); r.run(0.01);
  check(r.a.state === 'disabled', 'STOP on B disables A');
}

// ---- 7. No torque before a touch, no snap on arming with the knobs misaligned
console.log('Arming');
{
  const r = rig({ kind: 0, ratio: 1, stiff: 100 });
  r.mB.theta = d2r(120);                               // B far from A when enabled
  r.run(0.5);
  check(r.a.out === 0 && r.b.out === 0, 'no torque until a knob is turned');
  r.turn(r.mA, 3, 0.05); r.letGo(r.mA); r.run(1.0);
  const moved = Math.abs(r2d(r.mB.theta) - 120);
  check(moved < 3, `B does not snap to A on arming (moved ${moved.toFixed(1)} deg)`);
}

// ---- 7b. Ratio, direction or effect changed while linked: B does not jump (found in the browser, 2 Dec)
console.log('Settings changed mid-session');
{
  const r = rig({ kind: 0, ratio: 1, reverse: 0, stiff: 60, slip: 60 });
  r.run(0.2); r.turn(r.mA, 200, 1.5); r.letGo(r.mA); r.run(1.0);    // A far from zero
  const b0 = r2d(r.mB.theta);
  r.a.params.pair.ratio = 4; r.a.params.pair.reverse = 1; r.run(1.0);
  check(Math.abs(r2d(r.mB.theta) - b0) < 3, `ratio 1 -> 4 reversed: B stays put (moved ${(r2d(r.mB.theta) - b0).toFixed(1)} deg)`);
  r.turn(r.mA, 360, 2.0); r.run(1.0);
  const dB = r2d(r.mB.theta) - b0;
  check(Math.abs(dB + 90) < 10, `then A one turn -> B ${dB.toFixed(0)} deg (want about -90)`);
  r.a.params.pair.kind = 1; r.run(3.0); r.a.params.pair.kind = 0; const b1 = r2d(r.mB.theta); r.run(1.0);
  check(Math.abs(r2d(r.mB.theta) - b1) < 3, 'switching to Two-key and back: B stays put');
}

// ---- 8. Two-key launch
console.log('Two-key launch');
function keys(dtB) {
  const r = rig({ kind: 1, key: 90, window: 0.5, spring: 40 });
  r.run(0.2); r.turn(r.mA, 2, 0.05); r.letGo(r.mA); r.run(0.8);
  const turnKey = (m) => { r.turn(m, 100, 0.25); };
  turnKey(r.mA); if (dtB > 0) r.run(dtB); turnKey(r.mB); r.run(0.3);
  return r;
}
{
  const r = keys(0.1);
  check(r.pr.ps.phase === 'launch', `turned 0.35 s apart (window 0.5): ${r.pr.ps.phase} (dt ${r.pr.ps.dt.toFixed(2)} s)`);
  const a = r2d(r.mA.theta), b = r2d(r.mB.theta);
  check(a > 85 && a < 96 && b > 85 && b < 96, `both keys sit at the end stop (${a.toFixed(0)}, ${b.toFixed(0)} deg)`);
  r.letGo(r.mA); r.letGo(r.mB); r.run(1.0);
  check(r2d(r.mA.theta) > 80, 'after launch the keys stay clicked in when let go');
  r.turn(r.mA, -100, 0.4); r.turn(r.mB, -100, 0.4); r.letGo(r.mA); r.letGo(r.mB); r.run(1.0);
  check(r.pr.ps.phase === 'ready', 'turning both back makes it ready again: ' + r.pr.ps.phase);
  check(r.log.cuts === 0, 'no oscillation cut');
}
{
  const r = keys(0.8);
  check(r.pr.ps.fails >= 1 && r.pr.ps.launches === 0, `turned 1.05 s apart: failed (fails ${r.pr.ps.fails}, launches ${r.pr.ps.launches})`);
  r.letGo(r.mA); r.letGo(r.mB); r.run(1.5);
  const a = r2d(r.mA.theta), b = r2d(r.mB.theta);
  check(a < 10 && b < 10, `after a fail both keys spring back (${a.toFixed(0)}, ${b.toFixed(0)} deg)`);
}
{
  // let go of a key before it clicks in: it springs back
  const r = rig({ kind: 1, key: 90, window: 0.5, spring: 40 });
  r.run(0.2); r.turn(r.mA, 2, 0.05); r.letGo(r.mA); r.run(0.5);
  r.turn(r.mA, 50, 0.3); r.letGo(r.mA); r.run(1.0);
  check(r2d(r.mA.theta) < 5, `half-turned key springs back (${r2d(r.mA.theta).toFixed(1)} deg)`);
}

{
  // at the 5 % bring-up cap the key spring must still beat the motor's stiction (found in the browser, 2 Dec)
  for (const spring of [10, 40]) {
    const r = rig({ kind: 1, key: 90, window: 0.5, spring }, { cap: 5 });
    r.run(0.2); r.turn(r.mA, 2, 0.05); r.letGo(r.mA); r.run(0.5);
    r.turn(r.mA, 100, 0.25); r.run(0.8); r.turn(r.mB, 100, 0.25);     // A alone too long: fail
    r.letGo(r.mA); r.letGo(r.mB); r.run(2.5);
    const a = r2d(r.mA.theta), b = r2d(r.mB.theta);
    check(r.pr.ps.fails >= 1 && a < 27 && b < 27 && r.pr.ps.phase === 'ready',
          `5 % cap, spring ${spring}: after a fail both keys return (${a.toFixed(0)}, ${b.toFixed(0)} deg, ${r.pr.ps.phase})`);
  }
}

// ---- 9. Light grip and stiffness sweep: no oscillation cuts
console.log('Light grip, stiffness 10-100 %, ratios 1-8');
{
  let worst = 0;
  for (const stiff of [10, 60, 100]) for (const ratio of [1, 2, 4, 8]) for (const rev of [0, 1]) {
    const r = rig({ kind: 0, ratio, reverse: rev, stiff, slip: 45 }, { grip: 0.8 });
    r.run(0.2); r.turn(r.mA, 3, 0.05);
    r.turn(r.mA, 200, 0.4); r.letGo(r.mA); r.run(1.0);          // flick and let go
    r.hold(r.mB); r.turn(r.mA, -60, 0.3); r.letGo(r.mB); r.letGo(r.mA); r.run(1.0);
    worst += r.log.cuts;
    if (r.log.cuts) console.log(`    cut: stiff ${stiff} ratio ${ratio} rev ${rev}`);
  }
  check(worst === 0, 'no oscillation cut in any combination');
}

// ---- 10. (2 Dec) gearbox 8:1: a hand on B (psionic001: "too hard to turn the gear (B)")
console.log('Gearbox 8:1, hand on B');
{
  for (const secs of [2, 1, 0.5]) {
    const r = rig({ kind: 0, ratio: 8, reverse: 0, stiff: 60, slip: 60 });
    r.run(0.2); r.turn(r.mB, 5, 0.1);
    let peak = 0; const from = r.mB.theta; r.mB.hand.held = true;
    r.run(secs, x => { r.mB.hand.target = from + d2r(90) * Math.min(1, x / secs); r.mB.hand.targetW = d2r(90) / secs; peak = Math.max(peak, Math.abs(r.mB.hand.torque)); });
    check(peak < 0.25 && r.a.state === 'active', `B a quarter turn in ${secs} s: hand ${peak.toFixed(2)} N.m (was 0.40-0.75), A at ${Math.abs(toRpm(r.mA.w)).toFixed(0)} rpm, under the ${0.8 * r.a.tripRpm} rpm limit`);
  }
}

// ---- 11. ZERO BOTH: unlock (no torque), turn each knob anywhere, lock: new zeros, no snap
console.log('Zero both: unlock, set, lock');
for (const kind of [0, 2, 3, 4]) {
  const r = rig({ kind, ratio: 1, reverse: 0, stiff: 60, slip: 60, line: 90, delay: 0, obst: 0, wall: 45, nA: 30, nB: 70, click: 50 });
  r.run(0.2); r.turn(r.mA, 5, 0.1); r.letGo(r.mA); r.run(0.5);
  r.pr.setFree(true);
  r.turn(r.mA, 70, 0.6); r.turn(r.mB, -40, 0.6);
  const maxT = Math.max(Math.abs(r.a.out), Math.abs(r.b.out));
  r.letGo(r.mA); r.letGo(r.mB); r.run(0.5);
  const a0 = r.mA.theta, b0 = r.mB.theta;
  check(maxT < 0.005, `kind ${kind}: unlocked, both turn freely (A ${r2d(r.mA.theta).toFixed(0)}, B ${r2d(r.mB.theta).toFixed(0)} deg, torque ${maxT.toFixed(3)})`);
  r.pr.setZero(); r.run(1.0);
  const jump = Math.max(Math.abs(r2d(r.mA.theta - a0)), Math.abs(r2d(r.mB.theta - b0)));
  check(!r.pr.ps.free && jump < 3 && Math.abs(r2d(r.a.theta - r.a.zero)) < 3 && Math.abs(r2d(r.b.theta - r.b.zero)) < 3,
        `kind ${kind}: locked at the new zero without a snap (moved ${jump.toFixed(1)} deg)`);
  if (kind === 0) {
    r.turn(r.mA, 90, 1.0); r.letGo(r.mA); r.run(1.0);
    check(Math.abs(r2d((r.b.theta - r.b.zero) - (r.a.theta - r.a.zero))) < 12, 'kind 0: linked again from the new zeros');
  }
}

// ---- 12. Tug of war
console.log('Tug of war');
{
  const r = rig({ kind: 2, stiff: 70, line: 60 });
  r.run(0.2); r.turn(r.mA, 5, 0.1);
  r.turn(r.mA, 130, 1.5); r.run(0.2);
  check(r.pr.ps.winsA === 1, `A pulls B past the line: A wins (rope ${r2d(r.pr.ps.rope).toFixed(0)} deg, wins ${r.pr.ps.winsA}:${r.pr.ps.winsB})`);
  r.letGo(r.mA); r.run(2.0);
  check(r.pr.ps.tug === 'play' && r.log.cuts === 0, 'next round starts by itself');
  r.hold(r.mA); r.turn(r.mB, 90, 1.0); r.run(0.3);
  check(Math.abs(r.a.out) > 0.05, `B pulls: A feels it (${r.a.out.toFixed(2)} N.m)`);
}

// ---- 13. Remote surgery: the wall is felt at A; delay makes it shaky but never runs away
console.log('Remote surgery');
for (const delay of [0, 50, 200]) for (const obst of [0, 1]) {
  const r = rig({ kind: 3, stiff: 60, delay, obst, wall: 40 });
  r.run(0.2); r.turn(r.mA, 5, 0.1);
  r.turn(r.mA, 30, 0.6); r.run(0.5);
  const free = Math.abs(r.mA.hand.torque);
  r.turn(r.mA, 50, 1.0); r.run(0.6);
  const into = Math.abs(r.mA.hand.torque), bDeg = r2d(r.mB.theta);
  r.letGo(r.mA); r.run(2.0);
  const ok = into > free + 0.05 && bDeg < (obst ? 80 : 50) && r.log.maxRpmB < 0.8 * r.a.tripRpm + 1;
  check(ok, `delay ${delay} ms, ${obst ? 'sponge' : 'wall'}: A feels it (${free.toFixed(2)} -> ${into.toFixed(2)} N.m), B stops at ${bDeg.toFixed(0)} deg, B max ${r.log.maxRpmB.toFixed(0)} rpm, cuts ${r.log.cuts}`);
}

// ---- 14. Two-person safe
console.log('Two-person safe');
{
  const sp = 3.6;                                              // degrees per number
  const r = rig({ kind: 4, nA: 30, nB: 70, click: 50 });
  r.run(0.2); r.turn(r.mA, 2, 0.05); r.letGo(r.mA); r.run(0.3);
  r.turn(r.mB, 70 * sp, 1.5); r.letGo(r.mB); r.run(1.0);
  check(r.pr.ps.sp === 'A', 'B first does nothing (A goes first)');
  r.turn(r.mA, 30 * sp + 1.2 - r2d(r.mA.theta), 1.2); r.letGo(r.mA); r.run(1.0);   // a simulated hand stops ~1 deg short
  check(r.pr.ps.sp === 'B', `A rests on its number: on to B (A at ${(r2d(r.mA.theta) / sp).toFixed(1)})`);
  r.turn(r.mB, -10, 0.3); r.turn(r.mB, 70 * sp + 1.2 - r2d(r.mB.hand.target), 0.4); r.letGo(r.mB); r.run(1.0);
  check(r.pr.ps.sp === 'open' && r.pr.ps.opens === 1, `B back on its number while A holds: OPEN (B at ${(r2d(r.mB.theta) / sp).toFixed(1)})`);
  r.run(5.5);
  check(r.pr.ps.sp === 'A' && r.pr.ps.opens === 1, 'locks again after 5 s, and stays locked with both still on their numbers');
  r.turn(r.mA, 20, 0.5); r.letGo(r.mA); r.run(0.5);
  check(r.pr.ps.sp === 'A', 'A moved off its number: B can not open it');
  r.turn(r.mA, -20, 0.5); r.letGo(r.mA); r.run(1.0);
  const before = r.pr.ps.scrambles;
  r.turn(r.mA, 15, 0.4); r.letGo(r.mA); r.run(0.5);
  check(r.pr.ps.scrambles > before || r.pr.ps.sp === 'A', `A moving off its number before B: start again (${r.pr.ps.sp}, scrambles ${r.pr.ps.scrambles})`);
}

// ---- 15. (2 Dec, round 2) Tug of war handicap: the helped player feels (1 - h) of the pull
console.log('Tug of war handicap');
for (const [hcap, hfor] of [[0, 0], [50, 0], [50, 1], [75, 0]]) {
  const r = rig({ kind: 2, stiff: 70, line: 170, hcap, hfor, tmode: 0 });
  r.run(0.2); r.turn(r.mA, 5, 0.1);
  r.hold(r.mB); r.turn(r.mA, hfor ? 40 : 40 / (1 - hcap / 100), 1.0); r.run(0.8);
  // the motors' pull on each knob (the hands also carry ~0.03 N.m of motor friction on top)
  const tA = Math.abs(r.a.out), tB = Math.abs(r.b.out), s = 1 - hcap / 100;
  const want = hfor ? 1 / s : s;                      // A / B
  check(Math.abs(tA / tB - want) < 0.05 * want && r.log.cuts === 0,
        `handicap ${hcap} % helps ${hfor ? 'B' : 'A'}: pull on A ${tA.toFixed(2)}, on B ${tB.toFixed(2)} N.m (A/B ${(tA / tB).toFixed(2)}, want ${want.toFixed(2)})`);
}
{
  // the helped knob turns further; it must not be stopped by the motor-driven speed limit
  const r = rig({ kind: 2, stiff: 70, line: 170, hcap: 75, hfor: 0, tmode: 0 });
  r.run(0.2); r.turn(r.mA, 5, 0.1); r.letGo(r.mA); r.run(0.3);
  r.turn(r.mB, 60, 0.5); r.letGo(r.mB); r.run(1.0);
  check(r.a.state === 'active' && r.b.state === 'active' && Math.abs(r2d(r.mA.theta)) > 120,
        `75 %: B pulls 60 deg quickly, A follows ${r2d(r.mA.theta).toFixed(0)} deg (about 4x), both still on`);
}
console.log('Handshake');
{
  const r = rig({ kind: 2, stiff: 40, line: 30, hcap: 0, hfor: 0, tmode: 1 });
  r.run(0.2); r.turn(r.mA, 5, 0.1);
  r.hold(r.mB); r.turn(r.mA, 120, 1.5); r.run(0.5);
  check(r.pr.ps.winsA === 0 && r.pr.ps.winsB === 0 && Math.abs(r.mB.hand.torque) > 0.05,
        `pulling far past the line: no win, B still feels it (${r.mB.hand.torque.toFixed(2)} N.m)`);
}

// ---- 16. Remote surgery notch: B drops into the groove and A feels it
console.log('Remote surgery notch');
for (const delay of [0, 100]) {
  const r = rig({ kind: 3, stiff: 60, delay, obst: 2, wall: 40 });
  r.run(0.2); r.turn(r.mA, 5, 0.1);
  let peak = 0;
  r.turn(r.mA, 25, 1.0); r.run(0.5);
  const base = Math.abs(r.mA.hand.torque);
  r.mA.hand.held = true; const from = r.mA.hand.target;
  r.run(2.0, x => { r.mA.hand.target = from + d2r(30) * Math.min(1, x / 2); r.mA.hand.targetW = d2r(15);
                    peak = Math.max(peak, Math.abs(r.mA.hand.torque)); });
  r.letGo(r.mA); r.run(2.0);
  check(peak > base + 0.05 && r.log.maxRpmB < 0.8 * r.a.tripRpm + 1 && r.log.cuts === 0,
        `delay ${delay} ms: A feels the notch (${base.toFixed(2)} -> peak ${peak.toFixed(2)} N.m), B max ${r.log.maxRpmB.toFixed(0)} rpm, cuts ${r.log.cuts}`);
}
{
  const r = rig({ kind: 3, stiff: 60, delay: 0, obst: 2, wall: 40 });
  r.run(0.2); r.turn(r.mA, 5, 0.1);
  r.turn(r.mA, 37, 1.0); r.letGo(r.mA); r.run(2.0);
  check(Math.abs(r2d(r.mB.theta) - 40) < 3, `let go near it: B settles in the notch (B at ${r2d(r.mB.theta).toFixed(1)} deg)`);
}

// ---- 17. Two-person safe, geared together
console.log('Two-person safe, geared');
{
  const sp = 3.6;
  // a person dialling by feel: aim, look, correct (the clutch pulls the dial a little off), then hold
  const dial = (r, m, n) => { for (let k = 0; k < 4; k++) { r.turn(m, n * sp - r2d(m.theta), 0.6); r.run(0.2); } r.hold(m); };
  const r = rig({ kind: 4, nA: 30, nB: 70, click: 50, geared: 1 }, { grip: 6 });
  r.run(0.2); r.turn(r.mA, 2, 0.05); r.letGo(r.mA); r.run(0.3);
  const a0 = r2d(r.mA.theta);
  r.turn(r.mB, 60, 1.0); r.letGo(r.mB); r.run(0.5);
  check(r2d(r.mA.theta) - a0 > 15, `B turned, A not held: the clutch drags A along (${(r2d(r.mA.theta) - a0).toFixed(0)} deg)`);
  dial(r, r.mA, 30); r.run(1.0);
  check(r.pr.ps.sp === 'B', `A on its number and held: on to B (A at ${(r2d(r.mA.theta) / sp).toFixed(1)})`);
  // working together: B dials, A corrects the drag, B checks again
  dial(r, r.mB, 70); dial(r, r.mA, 30); dial(r, r.mB, 70); r.run(1.0);
  check(r.pr.ps.opens >= 1, `both held on their numbers: OPENED (${r.pr.ps.opens}x, now ${r.pr.ps.sp}, scr ${r.pr.ps.scrambles}, A ${(r2d(r.mA.theta) / sp).toFixed(1)}, B ${(r2d(r.mB.theta) / sp).toFixed(1)})`);
  const r2 = rig({ kind: 4, nA: 30, nB: 70, click: 50, geared: 1 }, { grip: 6 });
  r2.run(0.2); r2.turn(r2.mA, 2, 0.05); r2.letGo(r2.mA); r2.run(0.3);
  dial(r2, r2.mA, 30); r2.run(1.0); r2.letGo(r2.mA); r2.run(0.5);
  const was = r2.pr.ps.sp, sc = r2.pr.ps.scrambles;
  r2.turn(r2.mB, 120, 1.5); r2.run(0.5);
  check(was === 'B' && r2.pr.ps.sp === 'A' && r2.pr.ps.scrambles > sc,
        `A let go while B dials: A is dragged off its number, start again (was ${was}, now ${r2.pr.ps.sp}, A at ${(r2d(r2.mA.theta) / sp).toFixed(1)})`);
}

// ---- 5 Dec (psionic001, linked shaft 6:1 at an 82 % cap, trip 530: "the faster motor overspeeds"; turning A "it seems
// to want to jump itself ahead, rather than being like a true gearbox")
console.log('Linked shaft 6:1, gear top speed and who leads');
{
  const P = { kind: 0, ratio: 6, reverse: 0, stiff: 18, slip: 19 };
  for (const rpm of [60, 90, 120]) {          // a hand spins B faster than the gear can take A
    const r = rig(P, { cap: 82 }); r.a.tripRpm = r.b.tripRpm = 530;
    r.run(0.2); r.turn(r.mB, 5, 0.1); r.run(0.3);
    let maxA = 0; const from = r.mB.theta; r.mB.hand.held = true;
    r.run(2, x => { r.mB.hand.target = from + d2r(rpm * 6) * x; r.mB.hand.targetW = d2r(rpm * 6); maxA = Math.max(maxA, Math.abs(toRpm(r.mA.w))); });
    check(r.a.state === 'active' && maxA < 0.8 * 530, `hand spins B at ${rpm} rpm (A would need ${rpm * 6}): A tops out at ${maxA.toFixed(0)} rpm, no trip (${r.a.state} ${r.a.stopReason})`);
  }
  for (const rpm of [60, 300]) {              // a hand on A: A never drives itself ahead of the hand
    const r = rig(P, { cap: 82 }); r.a.tripRpm = r.b.tripRpm = 530;
    r.run(0.2); r.turn(r.mA, 5, 0.1); r.run(0.3);
    const from = r.mA.theta, W = d2r(rpm * 6); r.mA.hand.held = true; let ahead = 0, n = 0, sum = 0;
    r.run(2, x => { r.mA.hand.targetW = Math.min(1, x / 0.3) * W; r.mA.hand.target = from + W * (x < 0.3 ? x * x / 0.6 : x - 0.15);
      if (x > 0.5) { n++; sum += r.mA.hand.torque; if (r.mA.hand.torque < -0.02) ahead++; } });
    check(ahead === 0 && sum / n > 0, `hand turns A at ${rpm} rpm: the hand always drives A (mean ${(sum / n).toFixed(3)} N.m, A ahead ${ahead} ms)`);
  }
}

// ---- 5 Dec (psionic001: "the robot's wall should be solid on both ends. Currently I can turn anticlock and make the robot
// end drive through the red zone"): the 50 deg block is solid from either side
console.log('Remote surgery, wall solid from both sides');
for (const dir of [1, -1]) {
  const r = rig({ kind: 3, stiff: 60, delay: 0, obst: 0, wall: 45 }, { cap: 50 });
  r.run(0.2); r.turn(r.mA, 3, 0.1); r.run(0.3);
  let lo = 1e9, hi = -1e9;
  const from = r.mA.theta; r.mA.hand.held = true;
  r.run(3, x => { r.mA.hand.target = from + dir * d2r(400) * Math.min(1, x / 2); const b = r2d(r.mB.theta); lo = Math.min(lo, b); hi = Math.max(hi, b); });
  const ok = dir > 0 ? hi < 45 + 20 : lo > 45 + 50 - 360 - 20;   // the wall gives ~16 deg under a hand pulling through the link
  check(ok && r.a.state === 'active', `hand on A turns ${dir > 0 ? 'clockwise' : 'anticlockwise'} 400 deg: robot stays out of the wall ` +
    `(B ${lo.toFixed(0)}..${hi.toFixed(0)} deg, wall 45..95 = -265 deg) ${r.a.state} cuts ${r.log.cuts}`);
}

console.log(fails ? `\n${fails} FAILED` : '\nALL PASS');
process.exit(fails ? 1 : 0);
