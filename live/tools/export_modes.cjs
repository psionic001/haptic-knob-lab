// Writes live/modes.json from app/engine.js so the Python controller uses the same
// mode list, slider ranges and defaults as the screen. Run: node tools/export_modes.cjs
const fs = require('fs'), path = require('path');
const live = path.resolve(__dirname, '..');
const src = fs.readFileSync(path.join(live, '..', 'app', 'engine.js'), 'utf8');
const HK = new Function(src + '; return HK;')();
const strip = list => list.map(p => { const o = Object.assign({}, p); delete o.show; return o; });
const out = {
  source: 'app/engine.js',
  hardCapPct: HK.C.HARD_CAP_PCT,
  modes: HK.MODES.map(m => ({ id: m.id, name: m.name, params: strip(m.params) })),
  singParams: strip(HK.SING_PARAMS),
  singModes: [...HK.SING_MODES],
};
fs.writeFileSync(path.join(live, 'modes.json'), JSON.stringify(out, null, 1));
console.log('modes.json written:', out.modes.length, 'modes');
