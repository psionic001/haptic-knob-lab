"""Hard-push smoothness (v0.3.1, psionic001 19 Nov): "If I move Drag hard, it clicks like notches", "Non-Newtonian
rumbles when pushed hard", "Gear Backlash rumbles when I move it slowly". A firm hand turns the knob at a steady
speed against the mode; over the last 1.5 s of steady turning we count clicks (the resisting torque collapsing by more than
half within 20 ms) and the ripple (torque wobble as % of its mean).
'T' = with a 0.3 degree, 9 Hz hand tremor on top.
Usage: python push_study.py"""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import hk_engine as hk


def run(mode, params, rpm, cap=30, grip=6, seconds=4.0, tremor_deg=0.0):
    C = hk.Const(); ctl = hk.Controller(C); m = hk.SimMotor(C); m.set_grip(grip)
    ctl.set_cap(cap); ctl.set_mode(mode)
    p = dict(ctl.params[mode]); p.update(params); ctl.set_params(mode, p)
    ctl.tick(m.counts()); ctl.enable()
    pend, th, w = 0, 0.0, rpm / 9.549
    T = []
    for i in range(int(seconds * 1000)):
        t = i / 1000
        ws = w * min(1, t / 0.3); th += ws * C.DT
        a = math.radians(tremor_deg)                       # physiological hand tremor, ~9 Hz
        m.hand.update(held=True, target=th + a * math.sin(2 * math.pi * 9 * t),
                      targetW=ws + a * 2 * math.pi * 9 * math.cos(2 * math.pi * 9 * t))
        tau = m.delay(pend / 1000 * C.RATED_NM)
        for _ in range(10):
            m.step(C.DT / 10, tau)
        pend = ctl.tick(m.counts())
        if t >= 2.5:     # v0.3.3: was 1.0; the softer honey spring (2 N.m/rad) takes ~1 s at 3 rpm to build a full-cap load
            T.append(-pend * math.copysign(1, w))          # resisting torque, units
    mean = sum(T) / len(T)
    ripple = math.sqrt(sum((x - mean) ** 2 for x in T) / len(T)) / max(abs(mean), 1) * 100
    clicks, k = 0, 0
    while k < len(T) - 20:
        if T[k] > 0.3 * abs(mean) and min(T[k:k + 20]) < 0.5 * T[k]:
            clicks += 1; k += 40
        else:
            k += 1
    return mean, ripple, clicks


CASES = [('drag', {'amount': 60, 'grip': 25}), ('drag', {'amount': 200, 'grip': 60}), ('drag', {'amount': 0, 'grip': 100}),
         ('nonnewt', {}), ('nonnewt', {'thick': 100, 'shock': 100}),
         ('backlash', {}), ('backlash', {'load': 100, 'visc': 100}), ('ratchet', {})]


def main():
    bad = 0
    print('%-9s %-30s %6s  %9s %8s %7s  %s' % ('mode', 'params', 'rpm', 'resist', 'ripple', 'clicks', 'verdict'))
    for mode, prm in CASES:
        for rpm, trem in ((3, 0), (15, 0), (60, 0), (3, 0.3), (15, 0.3)):
            mean, rip, cl = run(mode, prm, rpm, tremor_deg=trem)
            light = abs(mean) < 15        # under 5 % of the cap (300 units at 30 %): a thin fluid just follows the tremor
            ok = light or (cl == 0 and rip < 25)
            bad += not ok
            print('%-9s %-30s %4d%s  %7.0f u %7.0f %% %7d  %s' % (mode, str(prm)[:30], rpm, ' T' if trem else '  ', mean, rip, cl, 'smooth' if ok else 'ROUGH'))
    print('\nFAILED %d' % bad if bad else '\nALL PASS')
    return bad


if __name__ == '__main__':
    sys.exit(1 if main() else 0)
