"""Click pulse check (psionic001, 18 Nov): pulses fire once per detent, never at rest, and add no buzz.
Usage: python click_test.py"""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import hk_engine as hk

C = hk.Const()


def run(mode, params, path, cap=13, grip=6):
    """path: (seconds, deg/s, held). Returns (pulses fired, rows (deg, rpm, held))."""
    ctl = hk.Controller(C); m = hk.SimMotor(C); m.set_grip(grip)
    ctl.set_cap(cap); ctl.set_mode(mode)
    p = dict(ctl.params[mode]); p.update(params); ctl.set_params(mode, p)
    ctl.tick(m.counts()); ctl.enable()
    pend, tgt, fired, rows, prev_left = 0, 0.0, 0, [], 0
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
            if ctl.st.pulseLeft == ctl.st.pulseN - 1 and ctl.st.pulseLeft >= prev_left and ctl.st.pulseN > 0:
                fired += 1
            prev_left = ctl.st.pulseLeft
            rows.append((math.degrees(ctl.theta - ctl.zero), m.w * 9.549, held))
    return fired, rows


def rms(rows):
    return math.sqrt(sum(r[1] ** 2 for r in rows) / len(rows))


ok = True
for mode, base, step in [('notch', {}, 2.0), ('notch', {'step': 5, 'depth': 100}, 5.0), ('switch', {}, 45.0)]:
    for sharp in (1, 50, 100):
        pr = dict(base, sharp=sharp)
        for cap in (13, 30):
            turn = 10 * step if step < 40 else 135.0
            f, rows = run(mode, pr, [(0.3, 10, True), (2.0, turn / 2.0, True), (1.0, 0, True), (1.5, 0, False)], cap)
            expect = round((rows[2299][0] - rows[299][0]) / step)
            quiet = rms(rows[-1000:]) < 1
            good = abs(f - expect) <= 1 and quiet
            ok &= good
            print('%-6s %-28s cap %2d: %2d pulses for %2d detents passed, hands-off after %.2f rpm  %s'
                  % (mode, pr, cap, f, expect, rms(rows[-1000:]), 'OK' if good else 'FAIL'))
# resting right on a hump, light hand: must not keep firing
f, rows = run('notch', {'sharp': 100, 'step': 2}, [(0.3, 3.33, True), (3.0, 0, True)], cap=13, grip=0.8)
print('notch resting near a hump (light hand): %d pulses in 3 s  %s' % (f, 'OK' if f <= 2 else 'FAIL')); ok &= f <= 2
# ratchet back-off clicks
f, rows = run('ratchet', {'sharp': 100}, [(0.3, 20, True), (1.0, 60, True), (1.0, -50, True), (1.0, 0, False)], cap=13)
print('ratchet: %d back-off pulses for ~10 teeth, after %.2f rpm' % (f, rms(rows[-500:])))
print('\nALL PASS' if ok else '\nSOME FAILED')
