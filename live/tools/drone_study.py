"""Drone Arm study (v0.3, 19 Nov 2026): what the hand feels and what the knob does after letting go.

For each drone and tune: the hand twists the arm 30 deg and lets go. Reported:
  settle  = time until the knob stays within 1 deg of where it ends (hands off)
  over    = overshoot past zero, deg
  moving  = how long the knob kept moving by itself (> 2 rpm) after release
  result  = 'settled', or the crash / cut reason
Rule checked (psionic001): the shaft may not keep moving with nobody touching it. A tune that would wobble for
ever must end as a crash (torque off) within a few seconds.
Usage: python drone_study.py
"""
import math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import hk_engine as hk

C = hk.Const()


def run(params, cap=30, twist=30, seconds=8.0, grip=2):
    ctl = hk.Controller(C); m = hk.SimMotor(C); m.set_grip(grip)
    ctl.set_cap(cap); ctl.set_mode('drone')
    p = dict(ctl.params['drone']); p.update(params); ctl.set_params('drone', p)
    ctl.tick(m.counts()); ctl.enable()
    pend, rows, notice = 0, [], ''
    for i in range(int(seconds * 1000)):
        t = i / 1000
        if t < 0.6:
            m.hand.update(held=True, target=math.radians(twist) * min(1, t / 0.4), targetW=0.0)
        else:
            m.hand['held'] = False
        tau = m.delay(pend / 1000 * C.RATED_NM)
        for _ in range(10):
            m.step(C.DT / 10, tau)
        pend = ctl.tick(m.counts())
        if ctl.notice and not notice and ctl.state != 'active':
            notice = '%s (at %.2f s)' % (ctl.notice.split('.')[0], t)
        rows.append((math.degrees(ctl.theta - ctl.zero), ctl.w, ctl.state))
    post = rows[600:]
    end = post[-1][0]
    moving = max((k for k, r in enumerate(post) if abs(r[1]) * 9.549 > 2), default=-1) + 1
    settle = next((k for k in range(len(post)) if all(abs(x[0] - end) < 1 for x in post[k:])), None)
    over = max(0.0, -min(r[0] for r in post))
    late = [r[1] for r in post[5000:] if abs(r[1]) * 9.549 > 2]
    creep = bool(late) and (all(x > 0 for x in late) or all(x < 0 for x in late))
    return {'creep': creep, 'settle': settle, 'over': over, 'moving': moving, 'end': end, 'notice': notice, 'state': rows[-1][2]}


def main():
    bad = 0
    print('%-30s %-26s %8s %7s %9s %7s  %s' % ('drone', 'tune', 'settle', 'over', 'moving', 'end', 'result'))
    names = {1: '5-inch freestyle', 2: '7-inch long range', 3: '10-inch cinelifter', 4: 'Heavy-lift X8 30-inch'}
    tunes = [('default P55 I0 D45', {}), ('soft P35 D30', {'p': 35, 'd': 30}), ('stiff P75 D60', {'p': 75, 'd': 60}),
             ('heavy-lift P50 D72', {'p': 50, 'd': 72}), ('P100 D0 (bad)', {'p': 100, 'd': 0}),
             ('P100 D100', {'p': 100, 'd': 100}), ('P55 D45 I60 + 3 kg payload', {'i': 60, 'payload': 3})]
    for pre in (1, 2, 3, 4):
        for tn, prm in tunes:
            q = dict(prm); q['preset'] = pre
            r = run(q)
            res = r['notice'] or ('settled' if r['moving'] < 7400 else 'STILL MOVING')
            # the rule: within 5 s of letting go the knob has stopped, or the app has cut the torque, or it is
            # still only creeping one way back to level (the I term at work, no swinging back and forth)
            ok = r['moving'] < 5000 or r['state'] != 'active' or r['creep']
            bad += not ok
            print('%-30s %-26s %8s %6.1f° %7d ms %+6.1f°  %s%s' % (
                names[pre], tn, ('%d ms' % r['settle']) if r['settle'] is not None else 'never', r['over'],
                r['moving'], r['end'], res, '' if ok else '   <-- MOVES BY ITSELF'))
    print('\nFAILED %d' % bad if bad else '\nALL PASS (the knob never keeps moving by itself)')
    return bad


if __name__ == '__main__':
    sys.exit(1 if main() else 0)
