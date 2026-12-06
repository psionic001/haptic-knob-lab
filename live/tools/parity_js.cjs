// Runs the scenarios through the JavaScript Controller (app/engine.js) and prints the outputs.
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'engine.js'), 'utf8');
const HK = new Function(src + '; return HK;')();
const sc = JSON.parse(fs.readFileSync(path.join(__dirname, 'parity_scenarios.json'), 'utf8'));
const res = {};
for (const s of sc) {
  const c = new HK.Controller();
  const out = [];
  for (let i = 0; i < s.counts.length; i++) {
    for (const cmd of s.cmds) if (cmd[0] === i) {
      const [, k, v] = cmd;
      if (k === 'cap') c.setCap(v);
      else if (k === 'mode') c.setMode(v);
      else if (k === 'sing') Object.assign(c.sing, v);
      else if (k === 'enable') c.enable();
      else if (k === 'zero') c.setZero();
      else if (k === 'newNut') c.newNut();
      else if (k === 'lock') c.lockSafe();
      else if (k === 'clock') c.setClock(v);
      else if (k === 'params') Object.assign(c.params[c.mode], v);
      else if (k === 'speed') c.setSpeedLoop(v, 0.512);
    }
    const u = c.tick(s.counts[i]);
    out.push([u, c.state, +c.w.toFixed(9), c.governed ? 1 : 0, c.limited ? 1 : 0, c.csv ? 1 : 0, +c.vt.toFixed(9)]);
  }
  res[s.name] = out;
}
fs.writeFileSync(path.join(__dirname, 'parity_js_out.json'), JSON.stringify(res));
