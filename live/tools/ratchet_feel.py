"""Ratchet / Magnet Ends feel check (18 Nov 2026), on the simulated motor with the 4 ms drive delay.
A firm hand moves the knob along a scripted path; prints the torque felt in each phase.
Usage: python ratchet_feel.py
"""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import hk_engine as hk

C = hk.Const()


def drive(mode, params, path, cap=13, grip=6):
    """path: list of (seconds, deg_per_s, held). Returns per-ms rows (deg/s, torque % rated, nut turns, angle deg)."""
    ctl = hk.Controller(C)
    m = hk.SimMotor(C)
    m.set_grip(grip)
    ctl.set_cap(cap)
    ctl.set_mode(mode)
    p = dict(ctl.params[mode]); p.update(params); ctl.set_params(mode, p)
    ctl.tick(m.counts()); ctl.enable()
    pend, tgt, out = 0, 0.0, []
    for dur, rate, held in path:
        for _ in range(int(dur * 1000)):
            tgt += math.radians(rate) / 1000
            m.hand.update(held=held, target=tgt, targetW=math.radians(rate))
            tau = m.delay(pend / 1000 * C.RATED_NM)
            for _ in range(10):
                m.step(C.DT / 10, tau)
            pend = ctl.tick(m.counts())
            if not held:
                tgt = m.theta
            out.append((rate, pend / 10, ctl.st.nut / (2 * math.pi), math.degrees(ctl.theta - ctl.zero), m.w))
    return out


def stats(rows):
    tq = [r[1] for r in rows]
    return sum(tq) / len(tq), min(tq), max(tq)


def main():
    o = drive('ratchet', {}, [(0.3, 20, True), (2.0, 30, True), (1.0, 180, True), (1.5, -60, True), (1.0, 0, False)])
    for name, a, b in [('tighten slowly (30 deg/s)', 1.0, 2.3), ('tighten fast (180 deg/s)', 2.5, 3.3),
                       ('back off (60 deg/s)', 3.6, 4.8)]:
        mean, lo, hi = stats(o[int(a * 1000):int(b * 1000)])
        print('Ratchet %-26s torque %% rated: mean %+5.2f  range %+5.2f .. %+5.2f   nut %.2f turns'
              % (name, mean, lo, hi, o[int(b * 1000)][2]))
    tail = o[-500:]
    vib = math.sqrt(sum(r[4] ** 2 for r in tail) / len(tail)) * 60 / (2 * math.pi)
    print('Ratchet hands-off after backing off: speed RMS %.2f rpm (quiet if < 1)' % vib)
    o2 = drive('ratchet', {'build': 100}, [(0.3, 20, True), (8.0, 180, True)])
    print('Ratchet tension build (Tightens up by 100 %%): first second %.2f %%, after %.1f turns %.2f %%'
          % (stats(o2[300:1300])[0], o2[-1][2], stats(o2[-1000:])[0]))
    o3 = drive('magnet', {}, [(0.4, 50, True), (2.0, 0, False)])
    print('Magnet: let go at %.0f deg, ends at %.1f deg (range +/-60), final speed %.2f rpm'
          % (o3[399][3], o3[-1][3], o3[-1][4] * 60 / (2 * math.pi)))


if __name__ == '__main__':
    main()
