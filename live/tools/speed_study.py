"""Speed mode study (v0.2.15, 19 Nov 2026): Drag, Non-Newtonian and Learn PID on the drive's own speed
loop (CSV), simulated with the 4 ms link delay, the drive's 112 Hz torque filter and the measured
stick-slip friction. For each speed loop gain (C01.01, Hz) it reports:
  - drag felt (N.m per rad/s) while a hand turns the knob, vs the app-only limit (C_STABLE ~0.06)
  - whether the knob is quiet hands-off (no oscillation / buzz)
  - that the drive never drives the knob along by itself (no runaway after a flick)
  - Learn PID release from 90 deg: overshoot and settle
SIMULATOR ONLY: the drive's real loop, its speed filter and the gain scaling are assumptions.
Usage: python speed_study.py
"""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import hk_engine as hk
import drive_link as dl

C = hk.Const()


def run(mode, params, hz, cap, script, grip=6, kv_true=1.0, integral_true=False):
    """script(k) -> (held, target_rad, target_w). Returns per-ms rows (theta deg, w rad/s, drive torque N.m, csv).
    kv_true: the simulated drive's real gain as a multiple of what the app assumes.
    integral_true: simulate a drive that still integrates at C01.02 = 512 ms (i.e. the manual is wrong)."""
    Kv = dl.speed_kv(hz, 1.0)
    ctl = hk.Controller(C); m = hk.SimMotor(C); m.set_grip(grip)
    ctl.set_cap(cap); ctl.set_mode(mode)
    p = dict(ctl.params[mode]); p.update(params); ctl.set_params(mode, p)
    ctl.set_speed_loop(Kv, dl.SPEED_TI_MAX / 1e5)
    ctl.tick(m.counts()); ctl.enable()
    vq, pend, was_csv, rows = [], 0, False, []
    capnm = ctl.cap_nm()
    for k in range(len(script)):
        held, tgt, tw = script[k]
        if held is None:
            held, tgt, tw = False, m.theta, 0.0
        m.hand.update(held=held, target=tgt, targetW=tw)
        if ctl.csv:
            if not was_csv:
                m.csv_reset(); vq = []
            was_csv = True
            vq.append(ctl.vt)
            vt = vq.pop(0) if len(vq) > C.SIM_DELAY_TICKS + 1 else 0.0
            for _ in range(10):
                Kt, Ti = Kv * kv_true, ctl.spd['Ti']
                m.wMeas += hk.lp_a(2000, C.DT / 10) * (m.w - m.wMeas)
                e = vt - m.wMeas
                lim = capnm * Ti / Kt
                m.vInt = hk.clamp(m.vInt + e * C.DT / 10, -lim, lim) if integral_true else 0.0
                m.step(C.DT / 10, hk.clamp(Kt * (e + m.vInt / Ti), -capnm, capnm))
            m.q = []
        else:
            was_csv = False
            tau = m.delay(pend / 1000 * C.RATED_NM)
            for _ in range(10):
                m.step(C.DT / 10, tau)
        pend = ctl.tick(m.counts())
        rows.append((math.degrees(ctl.theta - ctl.zero), m.w, m.tauAct, ctl.csv, ctl.state, ctl.effT if ctl.csv else 0.0))
    return rows, Kv


def turn_script(rpm_list, seg_s=1.5, tail_s=1.0):
    """Hand turns at each speed for seg_s, then lets go."""
    out, th = [], 0.0
    for i in range(300):                       # arm: 3 deg slowly
        th = math.radians(3) * i / 300
        out.append((True, th, 0.0))
    for r in rpm_list:
        w = hk.from_rpm(r)
        for _ in range(int(seg_s * 1000)):
            th += w * C.DT
            out.append((True, th, w))
    out += [(None, 0, 0)] * int(tail_s * 1000)
    return out


def drag_slope(rows, start_ms, end_ms):
    ws = [r[1] for r in rows[start_ms:end_ms]]; ts = [r[2] for r in rows[start_ms:end_ms]]
    w = sum(ws) / len(ws); t = sum(ts) / len(ts)
    return -t / w if abs(w) > 1e-6 else 0.0


def quiet(rows, n=600):
    tail = rows[-n:]
    rms = math.sqrt(sum(r[1] ** 2 for r in tail) / len(tail)) * 60 / math.tau
    flips = sum(1 for a, b in zip(tail, tail[1:]) if (a[2] > 0.01) != (b[2] > 0.01))
    return rms, flips


def guard(rows):
    """The speed-mode guard in rt_worker.py, run on simulated rows. Returns the ms it trips, or None."""
    R = C.RATED_NM
    n = 0
    for k in range(len(rows)):
        w, tq, te = rows[k][1], rows[k][2] / R * 100, rows[k][5] / R * 100
        rpm = abs(w) * 60 / math.tau
        why = False
        if rows[k][3] and rows[k][4] == 'active' and rpm > 5:
            sw = hk.sign(w)
            res, exp = -tq * sw, -te * sw
            acc = (w - rows[k - 10][1]) / 0.01 if k >= 10 else 0.0
            slowing = -acc * sw > 50
            why = (res < -3 and rpm > 10) or (not slowing and exp > 3 and res < 0.25 * exp) \
                or res > 2.5 * max(exp, 0) + 5
        if why:
            n += 1
            if n > 50:
                return k
        else:
            n = max(0, n - 1)
    return None


def main():
    bad = 0
    print('== Drag: hand turns at 20 rpm then 120 rpm, then lets go (cap 30 %)')
    print('gain Hz  amount | full Kv  | felt @20rpm  @120rpm (N.m per rad/s) | hands-off rpm RMS, torque flips | state')
    for hz in (25, 50, 75, 100):
        for amt in (100, 200):
            rows, Kv = run('drag', {'amount': amt}, hz, 30, turn_script([20, 120]))
            s20 = drag_slope(rows, 1000, 1800); s120 = drag_slope(rows, 2500, 3300)
            rms, flips = quiet(rows)
            ok = rms < 1 and flips < 6 and rows[-1][4] == 'active'
            bad += not ok
            print('%6d   %4d%%  | %.3f    | %.3f       %.3f                     | %5.2f, %3d %s | %s'
                  % (hz, amt, Kv, s20, s120, rms, flips, '' if ok else '  <-- NOT QUIET', rows[-1][4]))
    print('   (app-only drag limit C_STABLE = %.3f N.m per rad/s)' % C.C_STABLE)

    print('\n== Runaway check: flick to 200 rpm and let go: the knob must slow down, never speed up')
    for hz in (25, 50, 100):
        for mode, prm in (('drag', {'amount': 20}), ('nonnewt', {}), ('pid', {'p': 0, 'i': 0, 'd': 10})):
            sc = turn_script([200], seg_s=0.4, tail_s=1.5)
            rows, Kv = run(mode, prm, hz, 30, sc)
            rel = len(sc) - 1500
            w0 = abs(rows[rel][1]); wmax = max(abs(r[1]) for r in rows[rel:])
            ok = wmax <= w0 * 1.02 + 0.5
            bad += not ok
            print('%4d Hz %-8s at release %5.0f rpm, max after %5.0f rpm %s' %
                  (hz, mode, w0 * 9.549, wmax * 9.549, 'OK' if ok else '<-- SPED UP'))

    print('\n== Non-Newtonian (base 30, thick 100, shock 50): resistance slow vs fast, cap 30 %')
    for hz in (50, 75, 100):
        rows, Kv = run('nonnewt', {'base': 30, 'thick': 100, 'shock': 50}, hz, 30, turn_script([10, 40, 120]))
        t10 = -sum(r[2] for r in rows[1000:1800]) / 800
        t40 = -sum(r[2] for r in rows[2500:3300]) / 800
        t120 = -sum(r[2] for r in rows[4000:4800]) / 800
        rms, flips = quiet(rows)
        print('%4d Hz: torque at 10 rpm %.3f, 40 rpm %.3f, 120 rpm %.3f N.m (cap %.2f) | hands-off %.2f rpm, %d flips'
              % (hz, t10, t40, t120, 0.3 * C.RATED_NM, rms, flips))

    print('\n== Learn PID, release from 90 deg (cap 30 %): overshoot deg / settle')
    for hz in (50, 75, 100):
        for pp, dd, ii in ((35, 30, 0), (35, 60, 5), (70, 60, 5), (100, 80, 5), (100, 100, 5)):
            sc = [(True, -math.radians(90) * min(1, k / 700), 0.0) for k in range(1500)] + [(None, 0, 0)] * 4000
            rows, Kv = run('pid', {'p': pp, 'i': ii, 'd': dd}, hz, 30, sc)
            post = [r[0] for r in rows[1500:]]
            ov = max(0.0, max(post))
            settle = next((k for k in range(len(post)) if all(abs(x) < 0.5 for x in post[k:k + 300])), None)
            rms, flips = quiet(rows)
            bad += settle is None and ii > 0
            print('%4d Hz  P %3d D %3d I %2d: overshoot %5.2f deg, within 0.5 deg after %s, end %+.2f deg, hands-off %.2f rpm'
                  % (hz, pp, dd, ii, ov, ('%4d ms' % settle) if settle is not None else 'never', post[-1], rms))
    print("\n== Wrong gain assumption (50 Hz, the app maximum): the drive's real speed-loop gain differs from what the app assumes")
    for kvt in (2.0, 1.5, 0.67, 0.5):
        for mode, prm, sc in (('drag', {'amount': 200}, turn_script([20, 120])),
                              ('drag', {'amount': 20}, turn_script([200], seg_s=0.4, tail_s=1.5)),
                              ('nonnewt', {'base': 30, 'thick': 100, 'shock': 50}, turn_script([10, 40, 120])),
                              ('pid', {'p': 70, 'i': 5, 'd': 60},
                               [(True, -math.radians(90) * min(1, k / 700), 0.0) for k in range(1500)] + [(None, 0, 0)] * 3000)):
            rows, Kv = run(mode, prm, 50, 30, sc, kv_true=kvt)
            rel = len(sc) - sum(1 for x in sc if x[0] is None)
            w0 = abs(rows[rel][1]); wmax = max(abs(r[1]) for r in rows[rel + 5:])
            rms, flips = quiet(rows)
            if mode == 'pid':      # PID is meant to move the knob back to 0: check it gets there and stops
                ok = rms < 1 and flips < 6 and abs(rows[-1][0]) < 1.0
            else:
                ok = rms < 1 and flips < 6 and wmax <= w0 * 1.02 + 0.5 and rows[-1][4] == 'active'
            bad += not ok
            print('gain x%.2f  %-8s release %4.0f rpm, max after %4.0f, hands-off %.2f rpm, %d flips, end %+.1f deg %s'
                  % (kvt, mode, w0 * 9.549, wmax * 9.549, rms, flips, rows[-1][0], 'OK' if ok else '<-- FAIL'))
    print("\n== Worker speed-mode guard (same rules as rt_worker.py): no false trips in normal use")
    false = 0
    for kvt in (0.5, 1.0, 2.0):
        for hz in (25, 50):
            for mode, prm, sc in (('drag', {'amount': 200}, turn_script([20, 120])),
                                  ('drag', {'amount': 100}, turn_script([5, 60, 200, 30])),
                                  ('drag', {'amount': 20}, turn_script([200], seg_s=0.4, tail_s=1.5)),
                                  ('nonnewt', {'base': 30, 'thick': 100, 'shock': 50}, turn_script([10, 40, 120])),
                                  ('nonnewt', {'base': 100, 'thick': 100, 'shock': 100}, turn_script([3, 200, 15]))):
                rows, Kv = run(mode, prm, hz, 30, sc, kv_true=kvt)
                t = guard(rows)
                if t is not None:
                    false += 1
                    print('  FALSE TRIP: gain x%.1f %d Hz %s %s at %d ms' % (kvt, hz, mode, prm, t))
    bad += false
    print('  %d false trips in 30 normal runs' % false)
    print("\n== If the manual is wrong and the drive still integrates at 512 ms: the knob springs back by itself;")
    print("   the guard must stop it (trip time from letting go; negative = while the hand still held it)")
    for hz in (25, 50):
        for mode, prm in (('drag', {'amount': 100}), ('drag', {'amount': 20}),
                          ('nonnewt', {'base': 30, 'thick': 100, 'shock': 50})):
            sc = turn_script([20, 120], tail_s=3.0)
            rows, Kv = run(mode, prm, hz, 30, sc, integral_true=True)
            rel = len(sc) - 3000
            t = guard(rows)
            ok = t is not None and t - rel < 100
            bad += not ok
            print('  %2d Hz %-8s %-45s %s' % (hz, mode, prm, (
                'guard stops it %+4d ms from letting go, knob moved %.0f deg by itself' %
                (t - rel, abs(rows[t][0] - rows[rel][0]) if t > rel else 0.0) if t is not None
                else 'NEVER STOPPED <-- FAIL') + ('' if ok else '  <-- FAIL')))
    print('\nFAILED %d' % bad if bad else '\nALL PASS (drag quiet, no runaway)')
    return bad


if __name__ == '__main__':
    sys.exit(1 if main() else 0)
