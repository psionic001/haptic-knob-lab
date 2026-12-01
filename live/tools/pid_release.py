"""Learn PID release test (19 Nov 2026): hold the knob off zero, let go, measure overshoot.
Simulated motor with the 4 ms drive delay. Usage: python pid_release.py
"""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import hk_engine as hk

C = hk.Const()


def release(p, d, i=0, cap=13, start_deg=45, hold_s=0.6, grip=6, mode='pid', extra=None):
    ctl = hk.Controller(C); m = hk.SimMotor(C); m.set_grip(grip)
    ctl.set_cap(cap); ctl.set_mode(mode)
    prm = dict(ctl.params[mode]); prm.update({'p': p, 'd': d, 'i': i} if mode == 'pid' else {}); prm.update(extra or {})
    ctl.set_params(mode, prm)
    ctl.tick(m.counts()); ctl.enable()
    pend, tgt = 0, 0.0
    peak_after, t_cross, rows = 0.0, None, []
    n_hold = int(hold_s * 1000)
    for k in range(n_hold + 3000):
        held = k < n_hold
        if held:   # move to the start angle in the first 0.3 s, then hold
            tgt = math.radians(start_deg) * min(1.0, k / 300)
        m.hand.update(held=held, target=tgt, targetW=0.0)
        tau = m.delay(pend / 1000 * C.RATED_NM)
        for _ in range(10):
            m.step(C.DT / 10, tau)
        pend = ctl.tick(m.counts())
        if not held:
            tgt = m.theta
        ang = math.degrees(ctl.theta - ctl.zero)
        if k >= n_hold:
            rows.append((ang, ctl.w, pend))
            if ang < 0:
                peak_after = min(peak_after, ang)
                if t_cross is None: t_cross = (k - n_hold)
    end = rows[-1][0]
    rpm = max(abs(r[1]) for r in rows) * 60 / (2 * math.pi)
    return -peak_after, end, t_cross, rpm, ctl.governed


if __name__ == '__main__':
    print('P   D   cap  start | overshoot deg (% of start) | ends at | crosses zero after | peak rpm')
    for cap in (5, 13, 30):
        for p in (10, 35, 70, 100):
            for d in (0, 15, 50, 100):
                ov, end, tc, rpm, gov = release(p, d, cap=cap)
                print('%3d %3d %4d%% %4d  | %6.1f (%3.0f %%)            | %+6.1f  | %s | %4.0f' %
                      (p, d, cap, 45, ov, 100 * ov / 45, end, ('%4d ms' % tc) if tc is not None else ' never ', rpm))
