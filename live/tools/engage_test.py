"""First-moments check (psionic001, 18 Nov): from rest, turn at a steady 30 or 90 rpm with a firm hand and
report how far the knob turns before torque first flows and before the effect is at full strength."""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import hk_engine as hk

C = hk.Const()


def engage(mode, params, rpm, cap=13):
    ctl = hk.Controller(C); m = hk.SimMotor(C); m.set_grip(6)
    ctl.set_cap(cap); ctl.set_mode(mode)
    p = dict(ctl.params[mode]); p.update(params); ctl.set_params(mode, p)
    ctl.tick(m.counts()); ctl.enable()
    pend, tgt, first, full = 0, 0.0, None, None
    for i in range(3000):
        tgt += math.radians(rpm * 6) / 1000
        m.hand.update(held=True, target=tgt, targetW=math.radians(rpm * 6))
        tau = m.delay(pend / 1000 * C.RATED_NM)
        for _ in range(10):
            m.step(C.DT / 10, tau)
        pend = ctl.tick(m.counts())
        ang = math.degrees(ctl.theta - ctl.zero)
        if first is None and pend != 0:
            first = ang
        if full is None and ctl.state == 'active' and ctl.ramp >= 1.0:
            full = ang
    return first, full


if __name__ == '__main__':
    for mode, params in [('notch', {}), ('drag', {'amount': 50}), ('nonnewt', {'base': 50}), ('texture', {}), ('switch', {}), ('setpos', {}), ('ratchet', {}), ('endstop', {}), ('spring', {}), ('magnet', {})]:
        for rpm in (30, 90):
            f, u = engage(mode, params, rpm)
            print('%-8s %3d rpm: torque starts after %5.1f deg, full strength after %5.1f deg' % (mode, rpm, f or -1, u or -1))
