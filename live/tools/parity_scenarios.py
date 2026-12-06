"""Builds scripted shaft trajectories + commands that exercise every mode and every safety rule."""
import json, math, os

def trajectory(n_ms):
    """Encoder counts for a scripted hand motion (deterministic)."""
    out, th = [], 0.0
    for i in range(n_ms):
        t = i / 1000
        if t < 0.3:   w = 0
        elif t < 1.0: w = 2.0                                   # slow wind ~19 rpm
        elif t < 1.6: w = -3.0
        elif t < 2.6: w = 25.0 * math.sin((t - 1.6) * 3)        # sweep up to ~240 rpm
        elif t < 4.6: w = 2 * math.pi * 20 * math.radians(3) * math.cos(2 * math.pi * 20 * t)  # buzz: oscillation trip
        elif t < 5.2: w = 1.0
        elif t < 5.6: w = 50.0                                  # ~480 rpm: overspeed trip
        else:         w = 0
        th += w / 1000
        out.append(round(th / (2 * math.pi) * 131072))
    return out

def scenarios():
    modes = ['free', 'setpos', 'drag', 'nonnewt', 'spring', 'pid', 'notch', 'switch',
             'endstop', 'magnet', 'ratchet', 'texture', 'flywheel',
             'drone', 'menu', 'radio', 'bungee', 'backlash', 'safe', 'clock', 'metro', 'choc', 'latch', 'drawer']
    sc = []
    counts = trajectory(6000)
    for m in modes:
        for cap, sing in ((5, False), (50, True)):
            cmds = [[0, 'cap', cap], [0, 'mode', m], [0, 'sing', {'on': sing, 'vol': 100, 'start': 10}],
                    [5, 'enable'], [1200, 'zero'], [5300, 'enable']]
            if m == 'pid':
                cmds.append([0, 'params', {'p': 100, 'i': 60, 'd': 0}])
            if m in ('notch', 'switch'):
                cmds.append([0, 'params', {'sharp': 100 if cap == 50 else 30}])
            if m == 'ratchet':
                cmds.append([2000, 'params', {'dir': -1, 'step': 2, 'click': 100, 'tension': 100, 'build': 100, 'sharp': 100}])
                cmds.append([3000, 'newNut'])
            if m == 'drone':
                cmds.append([0, 'params', {'preset': 1} if cap == 5 else {'preset': 0, 'p': 95, 'd': 10, 'payload': 3, 'i': 40}])
            if m == 'safe':
                cmds.append([0, 'params', {'n1': 10, 'n2': 4, 'n3': 30}])
                cmds.append([4800, 'lock'])
            if m == 'clock':                              # v0.5.0: ticks every second, 59.7 s in at the start
                cmds.append([0, 'clock', 59.7])
                cmds.append([0, 'params', {'style': 0, 'click': 100, 'power': 50} if cap == 50 else {'style': 1}])
            if m == 'metro':
                cmds.append([0, 'params', {'bpm': 200, 'swing': 45, 'beats': 3, 'click': 100, 'strength': 100} if cap == 50 else {}])
            if m == 'choc':                               # 5 Dec Chocolate Wheel: flipper, rubber, slap
                cmds.append([0, 'params', {'fric': 0, 'flip': 100, 'rubber': 30, 'click': 100, 'n': 12} if cap == 50 else {}])
            if m == 'latch':                              # 6 Dec Push Latch: short travel so the trajectory toggles it
                cmds.append([0, 'params', {'push': 6, 'out': 40, 'spring': 100, 'click': 100} if cap == 50 else {}])
            if m == 'drawer':                             # 6 Dec Soft-Close Drawer: both stops and the damper in reach
                cmds.append([0, 'params', {'travel': 90, 'zone': 60, 'soft': 100, 'fric': 0, 'mass': 1} if cap == 50 else {}])
            if m in ('drag', 'flywheel'):
                cmds.append([0, 'params', {'amount': 200, 'grip': 60} if m == 'drag' else {'fric': 0}])
            sc.append({'name': f'{m}-cap{cap}-sing{int(sing)}', 'counts': counts, 'cmds': cmds})
            if m in ('drag', 'nonnewt', 'pid'):          # v0.2.15 speed mode (drive speed loop)
                extra = {'drag': {'amount': 150}, 'nonnewt': {'base': 60, 'thick': 100, 'shock': 70},
                         'pid': {'p': 70, 'i': 20, 'd': 80}}[m]
                sc.append({'name': f'{m}-cap{cap}-speedloop', 'counts': counts,
                           'cmds': [c for c in cmds if c[1] != 'params'] + [[0, 'speed', 0.25], [0, 'params', extra]]})
    return sc

if __name__ == '__main__':
    here = os.path.dirname(os.path.abspath(__file__))
    with open(os.path.join(here, 'parity_scenarios.json'), 'w') as f:
        json.dump(scenarios(), f)
    print('written')
