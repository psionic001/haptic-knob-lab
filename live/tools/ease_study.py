"""Easing off after a hard push (v0.3.2, psionic001 19 Nov: "with Drag, it rumbles as I take the pressure off";
recording rec-20261119-150108-drag.csv: torque collapsing and recovering at ~55 Hz while the hand eases).
A hand turns the knob into the mode for 1 s, stops, then eases its push off over EASE seconds and lets go.
Counted from the stop: chatter = speed reversals faster than 0.5 rad/s, and the spring-back after letting go.
Usage: python ease_study.py"""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import hk_engine as hk


def run(mode, params, rpm=15, cap=50, grip=6, ease=0.3, tremor_deg=0.0, seconds=2.5):
    C = hk.Const(); ctl = hk.Controller(C); m = hk.SimMotor(C); m.set_grip(grip)
    ctl.set_cap(cap); ctl.set_mode(mode)
    p = dict(ctl.params[mode]); p.update(params); ctl.set_params(mode, p)
    ctl.tick(m.counts()); ctl.enable()
    pend, th, w = 0, 0.0, rpm / 9.549
    rev, lastsign, th_stop, th_rel, back = 0, 0, None, None, 0.0
    for i in range(int(seconds * 1000)):
        t = i / 1000
        a = math.radians(tremor_deg) * math.sin(2 * math.pi * 9 * t)
        if t < 1.0:
            ws = w * min(1, t / 0.3); th += ws * C.DT
            m.hand.update(held=True, target=th + a, targetW=ws)
        else:
            if th_stop is None:
                th_stop, lead = th, th - m.theta          # how far the hand is ahead of the knob (its push)
            k = min(1.0, (t - 1.0) / ease)
            held = k < 1.0
            if held:
                m.hand.update(held=True, target=th_stop - lead * k + a, targetW=-lead / ease)
            else:
                if th_rel is None:
                    th_rel = m.theta
                m.hand.update(held=False)
                back = max(back, -(m.theta - th_rel) * math.copysign(1, w))
            s = 0 if abs(m.w) < 0.5 else (1 if m.w > 0 else -1)
            if s and lastsign and s != lastsign:
                rev += 1
            if s:
                lastsign = s
        tau = m.delay(pend / 1000 * C.RATED_NM)
        for _ in range(10):
            m.step(C.DT / 10, tau)
        pend = ctl.tick(m.counts())
    return rev, math.degrees(back)


CASES = [('drag', {'amount': 200, 'grip': 25}), ('drag', {'amount': 60, 'grip': 25}), ('drag', {'amount': 200, 'grip': 100}),
         ('nonnewt', {}), ('nonnewt', {'thick': 100, 'shock': 100}), ('backlash', {'load': 100, 'visc': 100})]


def main():
    bad = 0
    print('%-8s %-28s %4s %5s %4s %5s  %8s %10s  %s' % ('mode', 'params', 'grip', 'ease', 'trem', 'rpm', 'chatter', 'springback', 'verdict'))
    for mode, prm in CASES:
        for grip, ease, trem, rpm in ((6, 0.3, 0, 15), (2, 0.3, 0, 15), (6, 0.05, 0, 15), (6, 1.0, 0.3, 15), (6, 0.3, 0, 60), (12, 0.3, 0.3, 5)):
            rev, back = run(mode, prm, rpm=rpm, grip=grip, ease=ease, tremor_deg=trem)
            # v0.3.6: Drag / Non-Newtonian trade some spring-back on a 50 ms let-go (6.5 deg at 200 %, was 2.7) for no
            # stroke-end rumble (stroke_study big strokes); psionic001's complaint three times running.
            lim = 7.0 if mode in ('drag', 'nonnewt') and ease <= 0.05 else 3.0
            ok = rev <= 20 and back < lim     # v0.3.1: 4 rough, 421 reversals in total, worst 13 deg; v0.3.2: 1 rough, 249, 2.2 deg
            bad += not ok
            print('%-8s %-28s %4d %5.2f %4.1f %5d  %8d %8.1f deg  %s' % (mode, str(prm)[:28], grip, ease, trem, rpm, rev, back, 'smooth' if ok else 'ROUGH'))
    print('\nFAILED %d' % bad if bad else '\nALL PASS')
    return bad


if __name__ == '__main__':
    sys.exit(1 if main() else 0)
