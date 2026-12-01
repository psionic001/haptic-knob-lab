"""Reverse-direction setting: on a drive whose positive is anticlockwise (like the bench A6),
the screen must read clockwise as clockwise, and a spring must still pull BACK (no positive
feedback) in every combination of drive direction and the app setting.  python tools/reverse_test.py"""
import math, multiprocessing as mp, os, sys, time
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from fake_e2e import Rig, check, results
TAU = 2 * math.pi

def run(hw_rev, app_rev):
    tag = 'drive %s, app %s' % ('reversed' if hw_rev else 'normal', 'REVERSE' if app_rev else 'normal')
    r = Rig({'fake_reversed': hw_rev})
    try:
        r.cmd(cmd='connect', fake=True); r.wait(lambda s: s['stage'] == 'look'); time.sleep(0.2)
        if app_rev:
            r.cmd(cmd='reverse', on=True); r.wait(lambda s: s['units'].get('reversed')); time.sleep(0.2)
        s0 = r.status(); th0, m0 = s0['theta'], s0['fakeMotor']
        r.hand_move(th0, th0 + math.radians(45), 0.5); time.sleep(0.3)
        s1 = r.status()
        ratio = (s1['theta'] - th0) / (s1['fakeMotor'] - m0)
        want = 1 if hw_rev == app_rev else -1
        check('%s: screen direction %s' % (tag, 'matches knob' if want == 1 else 'opposite (as first seen on the bench)'),
              abs(ratio - want) < 0.05, 'ratio %.2f' % ratio)
        r.cmd(cmd='measureStart'); time.sleep(0.1)
        th = r.status()['theta']; r.hand_move(th, th + TAU, 1.2); time.sleep(0.3)
        r.cmd(cmd='measureEnd', turns=1); r.wait(lambda s: s['units'].get('verified'))
        check('%s: units verified, direction setting kept' % tag,
              r.status()['units'].get('reversed', False) == app_rev)
        r.cmd(cmd='hand', held=False, target=0); time.sleep(0.2)
        r.cmd(cmd='listen'); r.wait(lambda s: s['stage'] == 'listen'); r.wait(lambda s: s['link']['healthyS'] > 3.2, 6)
        r.cmd(cmd='feel', checklist=True); r.wait(lambda s: s['stage'] == 'feel')
        r.cmd(cmd='settings', capPct=20); r.cmd(cmd='mode', mode='spring'); time.sleep(0.2)
        r.cmd(cmd='enable'); s = r.wait(lambda s: s['state'] == 'waiting', 2)
        th = s['theta']; r.hand_move(th, th + math.radians(90), 0.8); time.sleep(0.5)
        s = r.status(); rel = math.degrees(s['theta'] - s['zero'])
        check('%s: spring pulls back (app frame and real drive torque)' % tag,
              s['state'] == 'active' and rel > 30 and s['outUnits'] < 0 and s['drive']['torquePct'] < 0,
              'angle %.0f deg, cmd %d, drive %.1f %%' % (rel, s['outUnits'], s['drive']['torquePct']))
        r.cmd(cmd='hand', held=False, target=0)
        s = r.wait(lambda s: abs(math.degrees(s['theta'] - s['zero'])) < 2 and abs(s['w']) < 0.2, 3)
        rel = math.degrees(s['theta'] - s['zero'])
        check('%s: released, returns to zero (no runaway)' % tag, abs(rel) < 2 and s['state'] == 'active',
              'angle %.2f deg, state %s %s' % (rel, s['state'], s['stopReason']))
        r.cmd(cmd='reverse', on=not app_rev); time.sleep(0.3)
        check('%s: direction change refused while enabled' % tag, r.status()['units'].get('reversed', False) == app_rev)
    finally:
        r.close()

if __name__ == '__main__':
    mp.freeze_support()
    for hw, app in ((True, False), (True, True), (False, False), (False, True)):
        run(hw, app)
    n = sum(1 for x in results if not x[1]); print('\n%d checks, %d failed' % (len(results), n)); sys.exit(1 if n else 0)
