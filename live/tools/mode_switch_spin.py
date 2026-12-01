"""Mode switch while the knob spins (psionic001, 19 Nov: Flywheel spinning, click Menu -> Menu spun and clicked out of
control). Spin with Flywheel, let go, switch mode, hands off. The knob must slow down by itself, never be driven.
Usage: python mode_switch_spin.py [mode ...]"""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import hk_engine as hk


def run(to_mode, cap=30, spin_rpm=150, seconds=6.0):
    C = hk.Const(); ctl = hk.Controller(C); m = hk.SimMotor(C); m.set_grip(2)
    ctl.set_cap(cap); ctl.set_mode('flywheel'); ctl.selfRpm = 180
    p = dict(ctl.params['flywheel']); p.update({'fric': 0}); ctl.set_params('flywheel', p)
    ctl.tick(m.counts()); ctl.enable()
    pend, th, w_spin, rows = 0, 0.0, spin_rpm / 9.549, []
    for i in range(int((2.5 + seconds) * 1000)):
        t = i / 1000
        if t < 2.0:
            ws = w_spin * min(1, t / 1.5); th += ws * C.DT
            m.hand.update(held=True, target=th, targetW=ws)
        else:
            m.hand['held'] = False
        if abs(t - 2.5) < 1e-9:
            ctl.set_mode(to_mode)
        tau = m.delay(pend / 1000 * C.RATED_NM)
        for _ in range(10):
            m.step(C.DT / 10, tau)
        pend = ctl.tick(m.counts())
        if t >= 2.5:
            rows.append((abs(m.w) * 9.549, pend * m.w, ctl.state))
    at_switch = rows[0][0]
    late = max(r[0] for r in rows[3000:])           # 3 s after the switch
    pushed = sum(1 for r in rows if r[1] > 0 and r[0] > 20) / 1000.0
    return at_switch, late, pushed, rows[-1][0]


def main():
    modes = sys.argv[1:] or ['menu', 'notch', 'switch', 'radio', 'safe', 'bungee', 'magnet', 'endstop', 'spring',
                             'ratchet', 'texture', 'drag', 'nonnewt', 'backlash', 'drone', 'pid', 'setpos', 'free']
    bad = 0
    print('switch to   at switch   3-6 s later   motor pushed along   end    verdict')
    for md in modes:
        a, late, pushed, end = run(md)
        # hands off after a mode switch: by 3 s later it must have slowed down (or be held by the mode),
        # and the motor must not have spent long pushing it along above 20 rpm
        ok = late < max(20, 0.5 * a) and pushed < 0.3
        bad += not ok
        print('%-10s %7.0f rpm %9.0f rpm %12.2f s %10.0f rpm  %s' % (md, a, late, pushed, end, 'OK' if ok else 'RUNAWAY'))
    print('\nFAILED %d' % bad if bad else '\nALL PASS')
    return bad


if __name__ == '__main__':
    sys.exit(1 if main() else 0)
