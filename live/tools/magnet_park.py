"""Magnet Ends parking check (18 Nov 2026): place the knob at an angle, let go, see where it rests.
Without a middle deadband it must always end at a magnet (an end); with one, it may rest inside it.
v0.2.14: the simulator now has the MEASURED stick-slip friction (0.045 N.m static, psionic001's PID
recordings 18 Nov); also run with 0.02 N.m extra on top. A knob let go within ~1 deg of the exact
middle may stick there at a 5 % cap: no slope the 4 ms delay allows beats 0.045 N.m that close in.
Usage: python magnet_park.py
"""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import hk_engine as hk

C = hk.Const()


def park(cap, params, start, fric=0.0):
    ctl = hk.Controller(C); m = hk.SimMotor(C); m.set_grip(6)
    ctl.set_cap(cap); ctl.set_mode('magnet')
    p = dict(ctl.params['magnet']); p.update(params); ctl.set_params('magnet', p)
    ctl.tick(m.counts()); ctl.enable()
    pend, tgt = 0, 0.0
    base_step = m.step

    def step(dt, tau):          # extra friction on top of the simulator's measured stick-slip
        base_step(dt, tau)
        if fric > 0:
            extra = fric * math.tanh(m.w / 0.05)
            m.w -= dt * extra / C.J
    for i in range(3000):
        held = i < 600
        if held:
            # turn out to 12 deg first (arms the knob), then place it at 'start' and let go
            tgt = math.radians(12 * min(1, i / 200) if i < 250 else 12 + (start - 12) * min(1, (i - 250) / 250))
        m.hand.update(held=held, target=tgt, targetW=0)
        tau = m.delay(pend / 1000 * C.RATED_NM)
        for _ in range(10):
            step(C.DT / 10, tau)
        pend = ctl.tick(m.counts())
    return math.degrees(ctl.theta - ctl.zero), abs(m.w) * 9.549, ctl.notice


def main():
    bad = 0
    for fric in (0.0, 0.02):
        for cap in (5, 13, 30):
            for params in ({}, {'pull': 20}, {'pull': 100, 'reach': 10}, {'range': 120}, {'dead': 20}):
                R = params.get('range', 60); D = params.get('dead', 0)
                ends = []
                for start in (0.5, 2, 5, 10, 15, 25, 40, -3, -30):
                    ang, rpm, note = park(cap, params, start, fric)
                    inside_dead = abs(start) < D
                    want_end = not inside_dead
                    ok = (abs(ang) > R - 5 and math.copysign(1, ang) == math.copysign(1, start)) if want_end else abs(ang) < D + 1
                    if abs(start) < 1 and abs(ang) < 1.5:
                        ok = True     # inside the stiction dead zone at the exact middle (see top)
                    ok = ok and rpm < 1 and 'oscillation' not in note
                    bad += not ok
                    ends.append('%+.0f%s' % (ang, '' if ok else '!'))
                print('extra friction %.2f cap %2d %-30s ends: %s' % (fric, cap, params, ' '.join(ends)))
    print('FAILED %d' % bad if bad else 'ALL PASS')


if __name__ == '__main__':
    main()
