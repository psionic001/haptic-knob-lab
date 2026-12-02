"""v0.4.0: Two knob demo parity - Python Pair (live) vs JavaScript Pair (screen) give the same torque every ms.
Run from live/: python tools/pair_parity.py  (needs node: on the PATH or HK_NODE)."""
import glob, json, math, os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import hk_engine as hk

CPR = 131072
def deg(d): return int(round(d / 360 * CPR))

def scen(params, n, fa, fb, cap=50):
    return {'params': params, 'cap': cap, 'enableAt': 5,
            'cA': [deg(fa(i / 1000)) for i in range(n)], 'cB': [deg(fb(i / 1000)) for i in range(n)]}

S = []
ramp = lambda t0, t1, d: (lambda t: d * min(1, max(0, (t - t0) / (t1 - t0))))
for ratio in (1, 4):
    for rev in (0, 1):
        S.append(scen({'kind': 0, 'ratio': ratio, 'reverse': rev, 'stiff': 80, 'slip': 40}, 3000,
                      lambda t: 200 * math.sin(2.1 * t) * min(1, t), lambda t: 30 * math.sin(5 * t)))
S.append(scen({'kind': 0, 'ratio': 2, 'reverse': 0, 'stiff': 100, 'slip': 10}, 3000,
              lambda t: 720 * t, lambda t: 0.0))                                   # slip all the way
S.append(scen({'kind': 1, 'key': 90, 'window': 0.5, 'spring': 40}, 4000,
              lambda t: 2 * min(t, 0.1) * 10 + ramp(0.5, 0.8, 98)(t) - ramp(2.5, 2.8, 98)(t),
              lambda t: ramp(0.7, 1.0, 98)(t) - ramp(2.5, 2.8, 98)(t)))            # launch, then back
S.append(scen({'kind': 1, 'key': 90, 'window': 0.5, 'spring': 60}, 3000,
              lambda t: 2 * min(t, 0.1) * 10 + ramp(0.5, 0.8, 98)(t),
              lambda t: ramp(1.6, 1.9, 98)(t)))                                    # fail
with open(os.path.join(HERE, 'pair_parity.json'), 'w') as f:
    json.dump(S, f)

node = os.environ.get('HK_NODE') or 'node'
if node == 'node' and os.name == 'nt':
    c = sorted(glob.glob(os.path.expandvars(r'%APPDATA%\Elgato\StreamDeck\NodeJS\*\node.exe')))
    if c: node = c[-1]
js = json.loads(subprocess.run([node, os.path.join(HERE, 'pair_parity_js.cjs')], capture_output=True, text=True,
                               check=True).stdout)
bad = 0
for k, s in enumerate(S):
    a, b = hk.Controller(), hk.Controller()
    a.mode = 'pair'
    a.set_params('pair', s['params'])
    a.capPct = s['cap']
    pr = hk.Pair(a, b)
    worst = 0
    for i, (ca, cb) in enumerate(zip(s['cA'], s['cB'])):
        if i == s['enableAt']: a.enable()
        ua, ub = pr.tick(ca, cb)
        ja, jb = js[k]['res'][i]
        worst = max(worst, abs(ua - ja), abs(ub - jb))
    same = worst <= 1 and pr.ps.phase == js[k]['phase'] and pr.ps.launches == js[k]['launches'] and pr.ps.fails == js[k]['fails']
    bad += not same
    print('%-5s scenario %d %s: max diff %d units, phase %s/%s, launches %d, fails %d' % (
        'MATCH' if same else 'DIFF', k, s['params'], worst, pr.ps.phase, js[k]['phase'], pr.ps.launches, pr.ps.fails))
print('ALL MATCH' if not bad else '%d DIFFER' % bad)
sys.exit(1 if bad else 0)
