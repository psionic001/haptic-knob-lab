"""Safe Dial combination (v0.3.1, psionic001 19 Nov): RIGHT 3+ turns to the 1st number, LEFT passing the 2nd once and
stopping on it the 2nd time, RIGHT to the 3rd: opens. Anything else must not open. Stops count within 1 number (like a real lock's tumblers). Starts from 2217 deg (psionic001's
dial after the Flywheel). The simulated hand turns at ~30 rpm with a little tremor.
Usage: python safe_study.py"""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import hk_engine as hk

N1, N2, N3 = 25, 60, 10
SP = 2 * math.pi / 100


def goto(u0, n, d, extra_turns=0):
    """dial position (numbers) reached turning in direction d from u0 until showing n, plus extra full turns"""
    if d > 0:
        u = math.floor(u0) + ((n - math.floor(u0)) % 100 or 100)
    else:
        u = math.ceil(u0) - ((math.ceil(u0) - n) % 100 or 100)
    return u + d * 100 * extra_turns


def run(moves, start_deg=2217.0, cap=30, tremor=0.3):
    C = hk.Const(); ctl = hk.Controller(C); m = hk.SimMotor(C); m.set_grip(4)
    ctl.set_cap(cap); ctl.set_mode('safe')
    p = dict(ctl.params['safe']); p.update({'n1': N1, 'n2': N2, 'n3': N3}); ctl.set_params('safe', p)
    m.theta = math.radians(start_deg)
    ctl.tick(m.counts()); ctl.zero = 0.0; ctl.enable()
    u = m.theta / SP
    path = []
    for n, d, turns in moves:                 # build a list of target positions (numbers) at ~30 rpm
        u1 = goto(u, n, d, turns)
        steps = int(abs(u1 - u) / 50 * 1000) + 1
        path += [u + (u1 - u) * k / steps for k in range(1, steps + 1)]
        path += [u1] * 300                    # pause on the number
        u = u1
    pend, opened = 0, False
    for i, ut in enumerate(path):
        tr = tremor * math.sin(i * 0.37) * math.sin(i * 0.011)   # small wobble, under one number
        m.hand.update(held=True, target=(ut + tr) * SP, targetW=0.0)
        tau = m.delay(pend / 1000 * C.RATED_NM)
        for _ in range(10):
            m.step(C.DT / 10, tau)
        pend = ctl.tick(m.counts())
        opened = opened or ctl.st.safeOpen
    return opened, ctl.st.safeStage


CASES = [
    ('right combination', [(N1, 1, 3), (N2, -1, 1), (N3, 1, 0)], True),
    ('4 turns right first', [(N1, 1, 4), (N2, -1, 1), (N3, 1, 0)], True),
    ('only 2 turns right', [(N1, 1, 2), (N2, -1, 1), (N3, 1, 0)], False),
    ('1st number one off (26): allowed', [(26, 1, 3), (N2, -1, 1), (N3, 1, 0)], True),
    ('wrong 1st number (27)', [(27, 1, 3), (N2, -1, 1), (N3, 1, 0)], False),
    ('2nd number on 1st visit', [(N1, 1, 3), (N2, -1, 0), (N3, 1, 0)], False),
    ('2nd number on 3rd visit', [(N1, 1, 3), (N2, -1, 2), (N3, 1, 0)], False),
    ('wrong 2nd number (63)', [(N1, 1, 3), (63, -1, 1), (N3, 1, 0)], False),
    ('3rd number from the wrong side', [(N1, 1, 3), (N2, -1, 1), (N3, -1, 0)], False),
    ('scrambled, then right', [(40, 1, 1), (70, -1, 0), (N1, 1, 3), (N2, -1, 1), (N3, 1, 0)], True),
]


def run_repeat(times, start_deg, offset=0.0, tremor=0.3, cap=30):
    """v0.3.5 (psionic001 20 Nov: 'only works first time'; '7000 degrees, the lock does not work').
    One Controller, arrive at Safe from start_deg (no forced zero: the arrival must wrap the dial under one turn),
    open, press lock, open again ... Stops land `offset` numbers past the number (0.45 = on its edge)."""
    C = hk.Const(); ctl = hk.Controller(C); m = hk.SimMotor(C); m.set_grip(4)
    ctl.set_cap(cap)
    m.theta = math.radians(start_deg)
    ctl.tick(m.counts()); ctl.enable(); ctl.set_mode('safe')
    p = dict(ctl.params['safe']); p.update({'n1': N1, 'n2': N2, 'n3': N3}); ctl.set_params('safe', p)
    pend, results = 0, []
    if not (0 <= ctl.theta - ctl.zero < 2 * math.pi):
        return ['not wrapped (%.0f deg)' % math.degrees(ctl.theta - ctl.zero)]
    for k in range(times):
        u = (ctl.theta - ctl.zero) / SP
        path = []
        for n, d, turns in [(N1, 1, 3), (N2, -1, 1), (N3, 1, 0)]:
            u1 = goto(u, n, d, turns) + d * offset
            steps = int(abs(u1 - u) / 50 * 1000) + 1
            path += [u + (u1 - u) * j / steps for j in range(1, steps + 1)]
            path += [u1] * 400
            u = u1
        opened = False
        z = ctl.zero
        for i, ut in enumerate(path):
            tr = tremor * math.sin(i * 0.37) * math.sin(i * 0.011)
            m.hand.update(held=True, target=z + (ut + tr) * SP, targetW=0.0)
            tau = m.delay(pend / 1000 * C.RATED_NM)
            for _ in range(10):
                m.step(C.DT / 10, tau)
            pend = ctl.tick(m.counts())
            opened = opened or ctl.st.safeOpen
        results.append(opened)
        ctl.lock_safe()
        if not (0 <= ctl.theta - ctl.zero < 2 * math.pi):
            results.append('not wrapped after lock')
    return results


REPEATS = [
    ('3 opens in a row from 2217 deg', 2217.0, 0.0, 0.3),
    ('3 opens from 7000 deg (Flywheel)', 7000.0, 0.0, 0.3),
    ('3 opens from -7000 deg', -7000.0, 0.0, 0.3),
    ('3 opens, stops on the number edge', 2217.0, 0.45, 0.4),
    ('3 opens, edge the other side', 7000.0, -0.45, 0.4),
]


def main():
    bad = 0
    for name, start, off, tr in REPEATS:
        res = run_repeat(3, start, off, tr)
        ok = res == [True, True, True]
        bad += not ok
        print('%-36s %-22s %s' % (name, res, 'OK' if ok else 'FAIL'))
    print()
    for name, moves, want in CASES:
        got, stage = run(moves)
        ok = got == want
        bad += not ok
        print('%-32s %-8s (wanted %s)  %s' % (name, 'OPENED' if got else 'locked', 'open' if want else 'locked', 'OK' if ok else 'FAIL'))
    print('\nFAILED %d' % bad if bad else '\nALL PASS')
    return bad


if __name__ == '__main__':
    sys.exit(1 if main() else 0)
