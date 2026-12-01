"""Light-touch study (v0.3.3, psionic001 19 Nov 17:29-17:34 bench: Drag 200 % and Gear Backlash rumble when the knob
is handled lightly; the oscillation guard cut the torque 9 times; blackboxes show the command flicking
0 <-> full at 65-70 Hz). A soft finger (low grip) pushes the knob slowly through the mode, then holds still,
then pulls back. Counted: high-frequency torque (>30 Hz RMS, % of cap), speed reversals over 0.5 rad/s,
and whether the app's oscillation cut fired.
Usage: python light_study.py [mode]"""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import hk_engine as hk


def run(mode, params, grip=0.8, creep=0.3, cap=50, seconds=3.0, tremor_deg=0.0, rev_at=2.0):
    C = hk.Const(); ctl = hk.Controller(C); m = hk.SimMotor(C); m.set_grip(grip)
    ctl.set_cap(cap); ctl.set_mode(mode)
    p = dict(ctl.params[mode]); p.update(params); ctl.set_params(mode, p)
    ctl.tick(m.counts()); ctl.enable()
    pend, th = 0, 0.0
    cmds, rev, last, cut = [], 0, 0, False
    for i in range(int(seconds * 1000)):
        t = i / 1000
        v = creep if t < 1.2 else (0.0 if t < rev_at else -creep)
        th += v * C.DT
        a = math.radians(tremor_deg) * math.sin(2 * math.pi * 9 * t)
        # a light finger leads the knob: the push grows over the first 0.2 s
        m.hand.update(held=True, target=th + a, targetW=v)
        tau = m.delay(pend / 1000 * C.RATED_NM)
        for _ in range(10):
            m.step(C.DT / 10, tau)
        pend = ctl.tick(m.counts())
        if ctl.stopReason or (ctl.notice and 'scillation' in ctl.notice):
            cut = True
        if t > 0.3:
            cmds.append(pend)
            s = 0 if abs(m.w) < 0.5 else (1 if m.w > 0 else -1)
            if s and last and s != last:
                rev += 1
            if s:
                last = s
    # high-pass the command: subtract a 30 ms moving average
    hf, n = 0.0, 0
    for i in range(15, len(cmds) - 15):
        avg = sum(cmds[i - 15:i + 15]) / 30
        hf += (cmds[i] - avg) ** 2; n += 1
    capU = cap * 10
    return 100 * math.sqrt(hf / max(n, 1)) / capU, rev, cut


CASES = [('drag', {'amount': 200, 'grip': 25}), ('drag', {'amount': 100, 'grip': 25}), ('drag', {'amount': 50, 'grip': 0}),
         ('drag', {'amount': 200, 'grip': 0}), ('drag', {'amount': 200, 'grip': 100}), ('drag', {'amount': 20, 'grip': 50}),
         ('nonnewt', {}), ('nonnewt', {'thick': 100, 'shock': 100, 'base': 100}),
         ('backlash', {'play': 5, 'load': 30, 'visc': 30}), ('backlash', {'play': 4, 'load': 63, 'visc': 6}),
         ('backlash', {'play': 16, 'load': 63, 'visc': 30}), ('backlash', {'play': 1, 'load': 100, 'visc': 100})]


KICKS = [('drag', {'amount': 200, 'grip': 25}), ('drag', {'amount': 50, 'grip': 100}), ('drag', {'amount': 200, 'grip': 0}),
         ('nonnewt', {'thick': 100, 'shock': 100, 'base': 100}), ('backlash', {'load': 100, 'visc': 100}), ('backlash', {'play': 1, 'load': 100, 'visc': 6})]


def main():
    only = sys.argv[1:]
    bad = 0
    print('%-8s %-40s %5s %5s %4s  %6s %4s %4s  %s' % ('mode', 'params', 'grip', 'creep', 'trem', 'hf%', 'rev', 'cut', 'verdict'))
    for mode, prm in CASES:
        if only and mode not in only:
            continue
        for grip, creep, trem in ((0.3, 0.3, 0), (0.8, 0.3, 0), (0.8, 1.0, 0), (2, 0.3, 0), (6, 0.3, 0), (0.8, 0.3, 0.3), (0.3, 2.0, 0.3)):
            hf, rev, cut = run(mode, prm, grip=grip, creep=creep, tremor_deg=trem)
            ok = hf < 1.5 and rev <= 8 and not cut     # rev: Drag grip 100 creeping at 1 rad/s sticks and slips ~6 times
            bad += not ok
            print('%-8s %-40s %5.1f %5.1f %4.1f  %6.2f %4d %4s  %s' % (mode, str(prm), grip, creep, trem, hf, rev, 'CUT' if cut else '', 'quiet' if ok else 'RUMBLE'))
    print('RUMBLE cases: %d' % bad)
    # hands-off flick, at the measured delay and 1-2 ms longer (v0.3.2 honey swung at ~36 Hz from 4 ms)
    kb = 0
    for d in (3, 4, 5):
        hk.Const.SIM_DELAY_TICKS = d
        for mode, prm in KICKS:
            if only and mode not in only:
                continue
            worst = max(kick(mode, prm, w0) for w0 in (5, 15, 40))
            kb += worst > 1.0
            print('kick delay %d+1 ms %-8s %-40s swing after 0.7 s %5.1f rad/s  %s' % (d, mode, str(prm), worst, 'quiet' if worst <= 1.0 else 'SWINGS'))
    hk.Const.SIM_DELAY_TICKS = 3
    print('SWING cases: %d' % kb)
    return bad + kb




def kick(mode, params, w0=20.0, cap=50, seconds=1.2):
    """Hands-off flick: the knob is let go at w0 rad/s. Returns the speed swing (rad/s RMS) over the last 0.5 s."""
    C = hk.Const(); ctl = hk.Controller(C); m = hk.SimMotor(C)
    ctl.set_cap(cap); ctl.set_mode(mode)
    p = dict(ctl.params[mode]); p.update(params); ctl.set_params(mode, p)
    ctl.tick(m.counts()); ctl.enable()
    pend, th, out = 0, 0.0, []
    for i in range(int((0.3 + seconds) * 1000)):
        t = i / 1000
        if t < 0.3:
            th += w0 * min(1, t / 0.1) * C.DT
            m.hand.update(held=True, target=th, targetW=w0 * min(1, t / 0.1))
            m.set_grip(20)
        else:
            m.hand.update(held=False)
        tau = m.delay(pend / 1000 * C.RATED_NM)
        for _ in range(10):
            m.step(C.DT / 10, tau)
        pend = ctl.tick(m.counts())
        if t > 0.3 + seconds - 0.5:
            out.append(m.w)
    return math.sqrt(sum(x * x for x in out) / len(out))


if __name__ == '__main__':
    sys.exit(1 if main() else 0)
