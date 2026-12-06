"""Parity test: the Python controller (live) must match the JavaScript one (simulator) exactly."""
import json, os, subprocess, sys
here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(here))
import hk_engine as h
import parity_scenarios

NODE = os.environ.get('HK_NODE', 'node')
sc = parity_scenarios.scenarios()
with open(os.path.join(here, 'parity_scenarios.json'), 'w') as f:
    json.dump(sc, f)
subprocess.run([NODE, os.path.join(here, 'parity_js.cjs')], check=True)
js = json.load(open(os.path.join(here, 'parity_js_out.json')))

fails = 0
summary = []
for s in sc:
    c = h.Controller()
    states = set(); maxu = 0; bad = None
    for i, cnt in enumerate(s['counts']):
        for cmd in s['cmds']:
            if cmd[0] == i:
                k = cmd[1]; v = cmd[2] if len(cmd) > 2 else None
                if k == 'cap': c.set_cap(v)
                elif k == 'mode': c.set_mode(v)
                elif k == 'sing': c.sing.update(v)
                elif k == 'enable': c.enable()
                elif k == 'zero': c.set_zero()
                elif k == 'newNut': c.new_nut()
                elif k == 'lock': c.lock_safe()
                elif k == 'clock': c.set_clock(v)
                elif k == 'params': c.params[c.mode].update(v)
                elif k == 'speed': c.set_speed_loop(v, 0.512)
        u = c.tick(cnt)
        states.add(c.state); maxu = max(maxu, abs(u))
        j = js[s['name']][i]
        mine = [u, c.state, round(c.w, 9), int(c.governed), int(c.limited), int(c.csv), round(c.vt, 9)]
        if mine[0] != j[0] or mine[1] != j[1] or abs(mine[2] - j[2]) > 1e-6 or mine[3:6] != j[3:6] or abs(mine[6] - j[6]) > 1e-6:
            bad = (i, mine, j); break
    if bad:
        fails += 1
        print('MISMATCH', s['name'], 'at ms', bad[0], 'py', bad[1], 'js', bad[2])
    summary.append(f"{s['name']:<26} max |6071| {maxu:4d}  states {sorted(states)}")
print('\n'.join(summary))
print(f"\n{len(sc)} scenarios x {len(sc[0]['counts'])} ms: {'ALL MATCH' if not fails else str(fails) + ' MISMATCHED'}")
sys.exit(1 if fails else 0)
