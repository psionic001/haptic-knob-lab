// v0.4.0: runs the pair scenarios in tools/pair_parity.json through engine.js, prints units per ms as JSON.
const fs = require('fs'), path = require('path');
const HK = new Function(fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'engine.js'), 'utf8') + '; return HK;')();
const sc = JSON.parse(fs.readFileSync(path.join(__dirname, 'pair_parity.json'), 'utf8'));
const out = sc.map(s => {
  const a = new HK.Controller(), b = new HK.Controller();
  a.mode = 'pair'; Object.assign(a.params.pair, s.params); a.capPct = s.cap;
  const pr = new HK.Pair(a, b); const res = [];
  const gm = new Map((s.games || []).map(g => [g[0], g[1]]));     // v0.6.0 Games: feel commands at given ms
  s.cA.forEach((c, i) => {
    if (i === s.enableAt) a.enable();
    if (gm.has(i)) pr.setGame(gm.get(i));
    const [ua, ub] = pr.tick(c, s.cB[i]); res.push([ua, ub]);
  });
  const ps = pr.ps;
  return { res, phase: ps.phase, launches: ps.launches, fails: ps.fails, extra: [ps.winsA, ps.winsB, ps.opens, ps.scrambles, ps.sp] };
});
process.stdout.write(JSON.stringify(out));
