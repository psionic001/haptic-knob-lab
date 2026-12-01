"""Flywheel at Friction 0 (v0.3, 19 Nov 2026). psionic001: "0 friction = the wheel keeps spinning until resisted by
actual hand force". The motor supplies the shaft's own drag (estimate FLY_FF = 0.03 N.m), and the wheel only
feels the knob outside a +/-FLY_DEADBAND band, so it can never gain energy by itself.

Checks, for real shaft friction 0.5x .. 1.6x the estimate (the bench motor's 0.045 static / 0.03 sliding):
  1. spin to ~100 rpm and let go: still spinning after 20 s, and never FASTER than at release (no runaway)
  2. a hand then grips it: it stops (the wheel's energy goes into the hand)
  3. Friction 20 %: it coasts down and stops by itself
  4. (v0.3.1, psionic001: "the knob must match the screen graphic 1:1") whenever the knob has stopped, the wheel has too
Usage: python flywheel_study.py
"""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import hk_engine as hk


def run(fric_scale, fric_pct, cap=30, mass=1.0, dia=250, spin_rpm=100):
    C = hk.Const()
    ctl = hk.Controller(C); m = hk.SimMotor(C); m.set_grip(2)
    m.F_STATIC = hk.SimMotor.F_STATIC * fric_scale
    m.F_KINETIC = hk.SimMotor.F_KINETIC * fric_scale
    ctl.set_cap(cap); ctl.set_mode('flywheel'); ctl.selfRpm = 180
    p = dict(ctl.params['flywheel']); p.update({'fric': fric_pct, 'mass': mass, 'dia': dia}); ctl.set_params('flywheel', p)
    ctl.tick(m.counts()); ctl.enable()
    pend, th, rows = 0, 0.0, []
    w_spin = hk.from_rpm(spin_rpm)
    T_spin, T_free, T_grip = 3.0, 20.0, 3.0
    for i in range(int((T_spin + T_free + T_grip) * 1000)):
        t = i / 1000
        if t < T_spin:                                   # hand spins it up over 3 s
            ws = w_spin * min(1, t / 2)
            th += ws * C.DT
            m.hand.update(held=True, target=th, targetW=ws)
        elif t < T_spin + T_free:
            m.hand['held'] = False
        else:                                            # a firm hand grabs it and holds still
            if not m.hand['held']:
                th = m.theta
            m.hand.update(held=True, target=th, targetW=0.0)
        tau = m.delay(pend / 1000 * C.RATED_NM)
        for _ in range(10):
            m.step(C.DT / 10, tau)
        pend = ctl.tick(m.counts())
        rows.append((m.w * 9.549, ctl.st.wv * 9.549, ctl.state))
    rel = int(T_spin * 1000)
    w_rel = abs(rows[rel][0])
    w_max = max(abs(r[0]) for r in rows[rel + 200:rel + int(T_free * 1000)])
    w_end_free = abs(rows[rel + int(T_free * 1000) - 1][0])
    w_end = sum(abs(r[0]) for r in rows[-500:]) / 500     # v0.3.2: mean over the last 0.5 s (one 1 ms stick-slip blip isn't a spin)
    # wheel still turning while the knob sits still (> 0.5 s after release, knob under 1 rpm)
    # (the first 0.5 s of a grab is excused: a capped motor needs ~0.1 s to stop a heavy wheel)
    g0 = rel + int(T_free * 1000)
    # "stopped" = under 1 rpm for the last 0.2 s (a springy hand rocks the knob through zero for a moment)
    still, run_ = [], 0
    for k, r in enumerate(rows):
        run_ = run_ + 1 if abs(r[0]) < 1 else 0
        still.append(run_ >= 200)
    idx = list(range(rel + 500, g0)) + list(range(g0 + 500, len(rows)))
    lag = max([abs(rows[k][1]) for k in idx if still[k]] or [0.0])
    return w_rel, w_max, w_end_free, w_end, rows[-1][2], lag


def main():
    bad = 0
    print('real friction  Friction  | at release  max after  after 20 s | gripped | verdict')
    for fs in (0.5, 0.8, 1.0, 1.2, 1.6, 2.0, 3.0):     # v0.3.2: 2x, 3x (the real knob coasted to a stop)
        for fp in (0, 20):
            w_rel, w_max, w_free, w_end, state, lag = run(fs, fp)
            if fp == 0:
                ok = w_max <= w_rel * 1.03 + 1 and w_free > 0.5 * w_rel and w_end < 2
                why = 'keeps spinning, stops in the hand' if ok else ''
            else:
                ok = w_max <= w_rel * 1.03 + 1 and w_free < 2 and w_end < 2
                why = 'coasts down and stops' if ok else ''
            if w_max > w_rel * 1.03 + 1:
                why = 'SPED UP BY ITSELF'
            if lag > 2:
                ok = False
                why = 'WHEEL STILL AT %.0f rpm WITH THE KNOB STOPPED' % lag
            bad += not ok
            print('   x%.1f         %3d %%    | %6.0f rpm  %6.0f rpm  %6.0f rpm  | %4.0f rpm | %s %s' % (
                fs, fp, w_rel, w_max, w_free, w_end, 'OK ' if ok else 'FAIL', why))
    print('\nFAILED %d' % bad if bad else '\nALL PASS')
    return bad


if __name__ == '__main__':
    sys.exit(1 if main() else 0)
