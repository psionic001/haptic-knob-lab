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
# v0.4.0 (2 Dec): gearbox 8:1 with friction help, tug of war, remote surgery (delay, wall, sponge), two-person safe
S.append(scen({'kind': 0, 'ratio': 8, 'reverse': 0, 'stiff': 60, 'slip': 60}, 3000,
              lambda t: 2 * min(t, 0.1) * 10 + 400 * math.sin(1.3 * t) * min(1, t), lambda t: 60 * math.sin(2 * t)))
S.append(scen({'kind': 2, 'stiff': 70, 'line': 60}, 5000,
              lambda t: 2 * min(t, 0.1) * 10 + ramp(0.5, 1.5, 150)(t) - ramp(3.5, 4.0, 150)(t), lambda t: ramp(0.5, 1.0, 10)(t)))
S.append(scen({'kind': 3, 'stiff': 60, 'delay': 100, 'obst': 0, 'wall': 45}, 3000,
              lambda t: 2 * min(t, 0.1) * 10 + ramp(0.3, 1.5, 90)(t), lambda t: ramp(0.4, 1.6, 60)(t)))
S.append(scen({'kind': 3, 'stiff': 40, 'delay': 0, 'obst': 1, 'wall': 30}, 2000,
              lambda t: 2 * min(t, 0.1) * 10 + 50 * math.sin(3 * t), lambda t: 40 * math.sin(3 * t - 0.2)))
S.append(scen({'kind': 4, 'nA': 30, 'nB': 70, 'click': 60}, 5000,
              lambda t: 2 * min(t, 0.1) * 10 + ramp(0.3, 0.9, 106)(t),
              lambda t: ramp(1.8, 2.6, 252)(t)))
S.append(scen({'kind': 4, 'nA': 30, 'nB': 70, 'click': 60}, 12000,              # open, re-lock, A off and back
              lambda t: 2 * min(t, 0.1) * 10 + ramp(0.3, 0.9, 106)(t) + ramp(9, 9.3, 20)(t) - ramp(9.6, 9.9, 20)(t),
              lambda t: ramp(1.8, 2.6, 252)(t)))
# v0.4.0 round 2 (2 Dec): tug handicap both ways, handshake, surgery notch, geared two-person safe
for hfor in (0, 1):
    S.append(scen({'kind': 2, 'stiff': 70, 'line': 60, 'hcap': 50, 'hfor': hfor, 'tmode': 0}, 5000,
                  lambda t: 2 * min(t, 0.1) * 10 + ramp(0.5, 1.5, 200)(t) + 30 * math.sin(4 * t), lambda t: ramp(0.5, 1.0, 40)(t)))
S.append(scen({'kind': 2, 'stiff': 50, 'line': 30, 'hcap': 25, 'hfor': 0, 'tmode': 1}, 4000,
              lambda t: 2 * min(t, 0.1) * 10 + 120 * math.sin(2 * t), lambda t: 60 * math.sin(1.5 * t)))
S.append(scen({'kind': 3, 'stiff': 60, 'delay': 30, 'obst': 2, 'wall': 40}, 3000,
              lambda t: 2 * min(t, 0.1) * 10 + ramp(0.3, 1.5, 70)(t), lambda t: ramp(0.4, 1.6, 50)(t)))
S.append(scen({'kind': 4, 'nA': 30, 'nB': 70, 'click': 60, 'geared': 1}, 6000,
              lambda t: 2 * min(t, 0.1) * 10 + ramp(0.3, 0.9, 106)(t),
              lambda t: ramp(1.8, 2.6, 252)(t) + 20 * math.sin(3 * t)))
# v0.6.0 (5 Dec) Games: the screen's feel commands at given ms (springs, walls, drag, detents + clicks, taps, buzz,
# rumble), on both knobs, while the hands move
GA = {'k': 2, 'x0': 0.3, 'c': 0.3, 'f': 0.1, 'lo': -0.5, 'hi': 0.9, 'det': 36, 'detA': 0.3, 'detS': 60}
GB = {'k': 0, 'c': 0.1, 'v0': 2, 'bias': 0.1, 'rum': 0.5, 'rumHz': 80}
for cap in (15, 50):
    sc = scen({'kind': 5, 'game': 3}, 4000, lambda t: 2 * min(t, 0.1) * 10 + 80 * math.sin(2.3 * t),
              lambda t: 2 * min(t, 0.1) * 10 + 120 * math.sin(1.1 * t), cap=cap)
    sc['games'] = [[0, {'reset': True, 'A': GA, 'B': GB}], [700, {'A': {'tap': 1, 'tapA': 0.8, 'tapS': 90, 'tapD': -1}}],
                   [900, {'B': {'bz': 1, 'bzA': 0.2, 'bzHz': 70, 'bzMs': 300}}], [1500, {'A': {'x0': -0.2, 'k': 30}}],
                   [2100, {'A': {'tap': 2}, 'B': {'tap': 5, 'tapA': 1, 'tapS': 20}}], [2600, {'B': {'lo': None, 'hi': 0.2, 'wk': 0.5}}],
                   [3000, {'A': {'k': 'bad', 'x0': float('nan') if False else 1e9, 'det': 0}, 'B': {'rum': 0}}],
                   [3500, {'reset': True}]]
    S.append(sc)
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
    gm = dict((g[0], g[1]) for g in s.get('games', []))
    for i, (ca, cb) in enumerate(zip(s['cA'], s['cB'])):
        if i == s['enableAt']: a.enable()
        if i in gm: pr.set_game(gm[i])
        ua, ub = pr.tick(ca, cb)
        ja, jb = js[k]['res'][i]
        worst = max(worst, abs(ua - ja), abs(ub - jb))
    extra = (pr.ps.winsA, pr.ps.winsB, pr.ps.opens, pr.ps.scrambles, pr.ps.sp)
    same = (worst <= 1 and pr.ps.phase == js[k]['phase'] and pr.ps.launches == js[k]['launches']
            and pr.ps.fails == js[k]['fails'] and list(extra) == js[k]['extra'])
    bad += not same
    print('%-5s scenario %d %s: max diff %d units, phase %s/%s, launches %d, fails %d, wins/opens %s / js %s' % (
        'MATCH' if same else 'DIFF', k, s['params'], worst, pr.ps.phase, js[k]['phase'], pr.ps.launches, pr.ps.fails,
        list(extra), js[k]['extra']))
print('ALL MATCH' if not bad else '%d DIFFER' % bad)
sys.exit(1 if bad else 0)
