"""Stroke study (v0.3.4, psionic001 20 Nov: "Drag still rumbles at all levels", rec-20261120-163454-drag.csv).
The recording: ~30 deg strokes back and forth at ~1.5 rad/s with short stops; the steady drag is smooth, but at
every stroke end the hold let go in 3 ms chunks (400 -> 250 -> 60 units) and the knob bounced at ~30 Hz.
Here a hand strokes the knob +/-15 deg (move, pause, move back, pause), with a springy hand (damping ratio 0.1,
like a real wrist; the default 0.3 hid the bounce). Counted after the first second:
  extra = speed reversals over 0.5 rad/s beyond the stroke's own (rumble), jump = biggest torque change in 3 ms (% cap).
Pass: no extra reversals and jumps under 10 % of the cap. v0.3.3 failed 6 of 12 (up to 29 extra, 21 % jumps).
Usage: python stroke_study.py"""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import hk_engine as hk


def stroke(mode, p, grip=6, amp_deg=30, period=1.6, cap=50, seconds=5.0, pause=0.25, zeta=0.1):
    C = hk.Const(); ctl = hk.Controller(C); m = hk.SimMotor(C)
    m.K_HAND = grip; m.C_HAND = 2 * zeta * math.sqrt(grip * C.J)
    ctl.set_cap(cap); ctl.set_mode(mode)
    q = dict(ctl.params[mode]); q.update(p); ctl.set_params(mode, q)
    ctl.tick(m.counts()); ctl.enable()
    pend, out, ws, A = 0, [], [], math.radians(amp_deg)
    mv = 0.5 - pause
    for i in range(int(seconds * 1000)):
        t = i / 1000; ph = (t % period) / period
        if ph < mv:
            x = -A / 2 * math.cos(math.pi * ph / mv); v = A / 2 * math.pi / mv / period * math.sin(math.pi * ph / mv)
        elif ph < 0.5:
            x, v = A / 2, 0.0
        elif ph < 0.5 + mv:
            x = A / 2 * math.cos(math.pi * (ph - 0.5) / mv); v = -A / 2 * math.pi / mv / period * math.sin(math.pi * (ph - 0.5) / mv)
        else:
            x, v = -A / 2, 0.0
        r = min(1.0, t / 0.6)
        m.hand.update(held=True, target=x * r, targetW=v * r)
        tau = m.delay(pend / 1000 * C.RATED_NM)
        for _ in range(10):
            m.step(C.DT / 10, tau)
        pend = ctl.tick(m.counts())
        if t > 1.0:
            out.append(pend); ws.append(m.w)
    rev, last = 0, 0
    for x in ws:
        s = 0 if abs(x) < 0.5 else (1 if x > 0 else -1)
        if s and last and s != last:
            rev += 1
        if s:
            last = s
    jump = max(abs(out[i] - out[i - 3]) for i in range(3, len(out))) / (cap * 10) * 100
    return max(0, rev - 2 * int((seconds - 1.0) / period + 1)), jump


CASES = [('drag', {'amount': 114, 'grip': 59}), ('drag', {'amount': 200, 'grip': 0}), ('drag', {'amount': 50, 'grip': 25}),
         ('drag', {'amount': 200, 'grip': 100}), ('nonnewt', {'thick': 100, 'shock': 100, 'base': 100}),
         ('backlash', {'play': 5, 'load': 63, 'visc': 30})]


def main():
    bad = 0
    print('%-8s %-42s %4s  %5s %7s  %s' % ('mode', 'params', 'grip', 'extra', 'jump', 'verdict'))
    for mode, prm in CASES:
        for grip in (2, 6, 15):
            extra, jump = stroke(mode, prm, grip=grip)
            ok = extra == 0 and jump < 10
            if mode == 'backlash':
                # not counted: the tooth clack is a deliberate 3 ms tick (jump ~35 %), and a very soft hand (grip 2)
                # lets the knob run across the play and rattle against the teeth (9 reversals), like real loose gears
                print('%-8s %-42s %4d  %5d %5.0f %%  %s' % (mode, str(prm), grip, extra, jump, 'info (clack/rattle)'))
                continue
            bad += not ok
            print('%-8s %-42s %4d  %5d %5.0f %%  %s' % (mode, str(prm), grip, extra, jump, 'smooth' if ok else 'RUMBLE'))
    # v0.3.6 (psionic001 21 Nov, rec-20261121-125406-drag): big fast strokes, 120 deg at up to ~11 rad/s, the drag pinned
    # at the cap. The bench showed his hand at ~15 N.m/rad. Counted: extra reversals only (at this speed the force
    # has to swing from +cap to -cap at each reversal, so the 3 ms jump is shown as info). Grip 6 is info: a very
    # soft springy wrist loaded to the full cap bounces on its own spring with any drag.
    print('\nBig fast strokes (120 deg, 1.2 s):')
    for prm in ({'amount': 114, 'grip': 59}, {'amount': 200, 'grip': 100}, {'amount': 50, 'grip': 25}):
        for grip in (6, 15, 30):
            for z in (0.1, 0.3):
                extra, jump = stroke('drag', prm, grip=grip, amp_deg=120, period=1.2, zeta=z, seconds=6)
                if grip < 15:
                    print('%-8s %-42s %4d z%.1f  %5d %5.0f %%  %s' % ('drag', str(prm), grip, z, extra, jump, 'info (very soft wrist)'))
                    continue
                ok = extra == 0
                bad += not ok
                print('%-8s %-42s %4d z%.1f  %5d %5.0f %%  %s' % ('drag', str(prm), grip, z, extra, jump, 'smooth' if ok else 'RUMBLE'))
    print('\nFAILED %d' % bad if bad else '\nALL PASS')
    return bad


if __name__ == '__main__':
    sys.exit(1 if main() else 0)
