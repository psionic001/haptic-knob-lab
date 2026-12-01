"""Buzz study (18 Nov 2026): runs every mode against the simulated motor WITH the measured ~4 ms
drive delay, and reports whether the knob keeps vibrating after a light touch.

Each case: ENABLE, a finger turns the knob 12 deg over 0.4 s, then either
  'off'   = lets go (hands off), or
  'light' = rests lightly on it (grip 0.8 N.m/rad).
Reported over 0.1-1.1 s after the finger stops: speed RMS (rpm), torque command RMS (% of cap) and the main frequency.
'BUZZ' = still vibrating; 'cut' = the app's oscillation cut fired.

Usage: python delay_study.py [mode ...]
"""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import hk_engine as hk

DEFAULT_CASES = [
    ('drag', {'amount': 51}, 13), ('drag', {'amount': 100}, 13), ('drag', {'amount': 200}, 13), ('drag', {'amount': 200}, 30), ('drag', {'amount': 30}, 20),
    ('setpos', {}, 13),
    ('notch', {}, 13), ('notch', {'step': 5, 'depth': 100}, 20),
    ('switch', {}, 13), ('endstop', {}, 13),
    ('notch', {'sharp': 100}, 13), ('notch', {'step': 5, 'depth': 100, 'sharp': 100}, 30),
    ('switch', {'sharp': 100}, 30), ('ratchet', {'sharp': 100}, 13),
    ('spring', {}, 13), ('pid', {}, 13), ('texture', {}, 13),
    ('flywheel', {}, 13), ('nonnewt', {}, 13),
    ('nonnewt', {'base': 50}, 13), ('nonnewt', {'base': 100}, 13), ('nonnewt', {'base': 100}, 30),
    ('nonnewt', {'base': 100, 'thick': 100, 'shock': 100}, 30), ('nonnewt', {'thick': 100, 'shock': 100}, 50),
    ('ratchet', {}, 13), ('ratchet', {'dir': -1, 'tension': 100, 'click': 100}, 30),
    ('magnet', {}, 13), ('magnet', {'pull': 100, 'reach': 10}, 30), ('magnet', {'dead': 20}, 13), ('magnet', {'pull': 100, 'dead': 30}, 30),
    # v0.3 (19 Nov): honey Drag / Non-Newtonian, Flywheel friction 0, and the new modes, at every stress level
    ('drag', {'amount': 200, 'grip': 100}, 13), ('drag', {'amount': 200, 'grip': 100}, 30), ('drag', {'amount': 200, 'grip': 100}, 50),
    ('drag', {'amount': 0, 'grip': 100}, 50), ('drag', {'amount': 200, 'grip': 0}, 50),
    ('nonnewt', {'thick': 100, 'shock': 100, 'base': 100}, 50),
    ('flywheel', {'fric': 0}, 13), ('flywheel', {'fric': 0, 'mass': 2, 'dia': 400}, 50),
    ('drone', {'preset': 1}, 13), ('drone', {'preset': 2}, 30), ('drone', {'preset': 3}, 30), ('drone', {'preset': 4}, 50),
    ('drone', {'preset': 1, 'p': 100, 'd': 100}, 50), ('drone', {'preset': 4, 'p': 100, 'd': 0}, 50),
    ('drone', {'preset': 1, 'p': 100, 'd': 0, 'i': 100}, 50), ('drone', {'preset': 4, 'payload': 10, 'i': 60}, 50),
    ('menu', {}, 13), ('menu', {'snap': 100, 'wall': 100, 'step': 5, 'sharp': 100}, 50),
    ('radio', {}, 13), ('radio', {'lock': 100, 'reach': 2, 'hiss': 100}, 50),
    ('bungee', {}, 13), ('bungee', {'strength': 100, 'stretch': 20, 'slack': 0}, 50),
    ('backlash', {}, 13), ('backlash', {'load': 100, 'visc': 100}, 50), ('backlash', {'play': 1, 'load': 100}, 30),
    ('safe', {}, 13), ('safe', {'click': 100}, 50),
]


def run(mode, params, cap, hold, seconds=3.0, delay_ticks=None, verbose=False, turn_deg=12):
    C = hk.Const()
    if delay_ticks is not None:
        C.SIM_DELAY_TICKS = delay_ticks
    ctl = hk.Controller(C)
    m = hk.SimMotor(C)
    ctl.set_cap(cap)
    ctl.set_mode(mode)
    if params:
        p = dict(ctl.params[mode]); p.update(params); ctl.set_params(mode, p)
    ctl.tick(m.counts())
    ctl.enable()
    pending = 0
    n = int(seconds * 1000)
    # Magnet Ends travels to an end after release (~0.25 s, one bounce), and a strong Ratchet can settle back
    # one tooth (~0.15 s): judge them once they have arrived
    w0 = 1.0 if mode in ('magnet', 'ratchet', 'switch') else 0.5
    tail = []
    cut = False
    cut_t = None
    m.set_grip(0.8 if hold == 'light' else 2)
    for i in range(n):
        t = i / 1000
        if t < 0.4:
            m.hand['held'] = True
            m.hand['target'] = math.radians(turn_deg) * t / 0.4
            m.hand['targetW'] = math.radians(turn_deg) / 0.4
        elif hold == 'light':
            m.hand['held'] = True
            m.hand['targetW'] = 0.0
        else:
            m.hand['held'] = False
        tau = m.delay(pending / 1000 * C.RATED_NM)
        for _ in range(10):
            m.step(C.DT / 10, tau)
        pending = ctl.tick(m.counts())
        if 'oscillation' in (ctl.notice or ''):
            cut = True
        if w0 <= t < w0 + 1.0:
            tail.append((m.w, pending))
        if cut and cut_t is None:
            cut_t = t
    w = [x[0] for x in tail]
    u = [x[1] for x in tail]
    rms_rpm = math.sqrt(sum(x * x for x in w) / len(w)) * 60 / (2 * math.pi)
    capu = max(ctl.cap_units(), 1)
    rms_cmd = math.sqrt(sum(x * x for x in u) / len(u)) / capu * 100
    # main frequency from zero crossings of speed
    zc = sum(1 for a, b in zip(w, w[1:]) if a * b < 0 and abs(a - b) > 0.05)
    f = zc / 2.0
    # vibration = speed minus its 20 ms moving average (catches buzz on top of a spinning wheel)
    avg = [sum(w[max(0, i - 10):i + 10]) / len(w[max(0, i - 10):i + 10]) for i in range(len(w))]
    vib = math.sqrt(sum((x - y) ** 2 for x, y in zip(w, avg)) / len(w)) * 60 / (2 * math.pi)
    buzz = (rms_rpm > 1.5 and f > 15) or vib > 1.0
    return {'vib': vib, 'rpm': rms_rpm, 'cmd': rms_cmd, 'hz': f, 'buzz': buzz, 'cut': cut, 'state': ctl.state,
            'limited': ctl.limited, 'cut_t': cut_t}


def main():
    sel = sys.argv[1:]
    cases = [c for c in DEFAULT_CASES if not sel or c[0] in sel]
    print('%-10s %-28s %4s  %-6s %7s %7s %6s  %s' % ('mode', 'params', 'cap', 'hand', 'rpm', 'cmd%', 'Hz', 'verdict'))
    for mode, params, cap in cases:
        for hold in ('off', 'light'):
            r = run(mode, params, cap, hold)
            v = ('BUZZ' if r['buzz'] else 'quiet') + (' cut@%.1fs' % r['cut_t'] if r['cut'] else '')
            print('%-10s %-28s %3d%%  %-6s %7.2f %7.1f %6.1f  %s' % (
                mode, str(params)[:28], cap, hold, r['rpm'], r['cmd'], r['hz'], v))


if __name__ == '__main__':
    main()
