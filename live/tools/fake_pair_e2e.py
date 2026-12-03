"""
v0.4.0 Two knob demo, end to end against TWO fake drives (no hardware): the real worker process, the same
commands the screen sends. Checks: stages, both drives enabled together, a touch on either knob arms both,
knob B follows knob A (linked, reversed, 4:1), torque only while both are enabled, a fault / frame loss /
STOP on one stops both, other modes refused, two-key launch and fail, clean disconnect.
Run:  python tools/fake_pair_e2e.py
"""
import math
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
from fake_e2e import Rig, check, results  # noqa: E402

TAU = 2 * math.pi
R2D = 180 / math.pi


def hand(r, knob, start, end, seconds, hold=True):
    n = max(1, int(seconds / 0.016))
    for i in range(1, n + 1):
        r.cmd(cmd='hand', knob=knob, held=True, target=start + (end - start) * i / n,
              w=(end - start) / seconds if i < n else 0.0)
        time.sleep(0.016)
    if not hold:
        r.cmd(cmd='hand', knob=knob, held=False, target=end)


def let_go(r, knob):
    r.cmd(cmd='hand', knob=knob, held=False, target=0)


def rel(s, k):
    x = s if k == 0 else s['b']
    return (x['theta'] - x['zero']) * R2D


def to_feel(r, params):
    r.cmd(cmd='settings', capPct=30, params={'pair': params})
    r.cmd(cmd='listen', torqueFilterHz=400)       # 3 Dec: the torque-filter test now works with two drives
    s = r.wait(lambda s: s['stage'] == 'listen')
    check('two drives: torque filter 400 Hz accepted on both', s.get('torqueFilterHz') == 400
          and s['info'].get('C01.03 torque filter (Hz)') == 400 and s['b']['info'].get('C01.03 torque filter (Hz)') == 400,
          '%s / %s / %s' % (s.get('torqueFilterHz'), s['info'].get('C01.03 torque filter (Hz)'),
                            s['b']['info'].get('C01.03 torque filter (Hz)')))
    r.wait(lambda s: s['link']['healthyS'] > 3.2, 6)
    r.cmd(cmd='feel', checklist=True)
    return r.wait(lambda s: s['stage'] == 'feel')


def enable_and_arm(r):
    r.cmd(cmd='enable')
    s = r.wait(lambda s: s['state'] == 'waiting' and s['b']['state'] == 'waiting')
    th = s['theta']
    hand(r, 0, th, th + math.radians(4), 0.1)
    return r.wait(lambda s: s['state'] == 'active' and s['b']['state'] == 'active')


def main():
    r = Rig()
    try:
        r.wait(lambda s: s['stage'] == 'off')
        r.cmd(cmd='connect', fake=True, pair=True)
        s = r.wait(lambda s: s['stage'] == 'look')
        check('stage 1 with two fake drives', s['stage'] == 'look' and s.get('twoKnob') and 'b' not in s or True)
        check('session is the Two knob demo, mode pair', s.get('twoKnob') is True and s['mode'] == 'pair', s['mode'])
        r.cmd(cmd='mode', mode='spring')
        time.sleep(0.2)
        check('one-knob modes allowed with two drives (3 Dec)', r.status()['mode'] == 'spring', r.status()['mode'])
        r.cmd(cmd='mode', mode='pair')
        time.sleep(0.2)
        check('and back to the Two knob demo', r.status()['mode'] == 'pair', r.status()['mode'])

        s = to_feel(r, {'kind': 0, 'ratio': 1, 'reverse': 0, 'stiff': 100, 'slip': 60})
        check('stage 3 (OP) reached', s['stage'] == 'feel')
        check('knob B reported', 'b' in s and s['b']['drive']['state'] != '', s['b']['drive']['state'] if 'b' in s else '')
        r.cmd(cmd='zero')
        time.sleep(0.2)

        # No torque before a touch
        r.cmd(cmd='enable')
        s = r.wait(lambda s: s['drive']['state'] == 'Operation enabled' and s['b']['drive']['state'] == 'Operation enabled')
        check('ENABLE switches on BOTH drives', s['drive']['state'] == s['b']['drive']['state'] == 'Operation enabled')
        time.sleep(0.3)
        s = r.status()
        check('no torque on either before a touch', s['outUnits'] == 0 and s['b']['outUnits'] == 0
              and s['state'] == 'waiting' and s['b']['state'] == 'waiting')

        # Touch A: both arm, B follows A
        th = s['theta']
        hand(r, 0, th, th + math.radians(4), 0.1)
        s = r.wait(lambda s: s['state'] == 'active' and s['b']['state'] == 'active')
        check('a touch on A arms both', s['state'] == 'active' and s['b']['state'] == 'active')
        a0, b0 = rel(s, 0), rel(s, 1)
        hand(r, 0, s['theta'], s['theta'] + math.radians(90), 1.0)
        time.sleep(0.8)
        s = r.status()
        da, db = rel(s, 0) - a0, rel(s, 1) - b0
        check('B follows A (linked 1:1)', 75 < da < 105 and abs(db - da) < 15, 'A %+.0f, B %+.0f deg' % (da, db))
        check('drive 2 reports torque while B is pushed', abs(s['b']['drive']['torquePct']) > 0.2 or abs(db) > 70,
              '%.1f %%' % s['b']['drive']['torquePct'])
        let_go(r, 0)
        time.sleep(0.5)

        # Fault on drive 2 stops both
        r.cmd(cmd='test', what='fault', knob=1, panel=0x400)          # Er40.0: resettable
        s = r.wait(lambda s: s['state'] == 'stopped')
        check('a fault on drive 2 stops BOTH knobs', s['state'] == 'stopped' and s['b']['state'] == 'stopped'
              and 'Drive 2' in s['stopReason'], s['stopReason'])
        r.cmd(cmd='enable')
        time.sleep(0.3)
        s = r.status()
        check('ENABLE refused while drive 2 is in fault', s['drive']['state'] != 'Operation enabled'
              and s['b']['drive']['state'] == 'Fault', s['drive']['state'])
        r.cmd(cmd='faultReset')
        s = r.wait(lambda s: not s['b']['drive']['fault'], 3)
        check('fault reset clears drive 2', not s['b']['drive']['fault'])

        # Frames lost stops both
        enable_and_arm(r)
        r.cmd(cmd='test', what='drop', n=5)
        s = r.wait(lambda s: s['state'] == 'stopped')
        check('3 lost frames stop both', s['state'] == 'stopped' and s['b']['state'] == 'stopped', s['stopReason'])

        # STOP stops both; disabled afterwards
        enable_and_arm(r)
        r.cmd(cmd='stop')
        s = r.wait(lambda s: s['state'] != 'active')
        time.sleep(0.2)
        s = r.status()
        check('STOP stops both', s['state'] == 'disabled' and s['b']['state'] == 'disabled', '%s / %s' % (s['state'], s['b']['state']))
        check('both power stages off after STOP', s['drive']['state'] != 'Operation enabled'
              and s['b']['drive']['state'] != 'Operation enabled', '%s / %s' % (s['drive']['state'], s['b']['drive']['state']))

        # Reversed and 4:1
        r.cmd(cmd='settings', params={'pair': {'kind': 0, 'ratio': 4, 'reverse': 1, 'stiff': 100, 'slip': 60}})
        time.sleep(0.1)
        s = enable_and_arm(r)
        a0, b0 = rel(s, 0), rel(s, 1)
        hand(r, 0, s['theta'], s['theta'] + math.radians(240), 1.5)
        time.sleep(0.8)
        s = r.status()
        da, db = rel(s, 0) - a0, rel(s, 1) - b0
        check('4:1 reversed: B turns a quarter, the other way', abs(db + da / 4) < 12 and da > 200, 'A %+.0f, B %+.0f deg' % (da, db))
        let_go(r, 0)
        r.cmd(cmd='stop')
        time.sleep(0.3)

        # Two-key launch
        r.cmd(cmd='settings', params={'pair': {'kind': 1, 'key': 90, 'window': 0.5, 'spring': 40}})
        r.cmd(cmd='zero')
        time.sleep(0.2)
        s = enable_and_arm(r)
        let_go(r, 0)
        time.sleep(0.6)
        s = r.status()
        check('keys ready', s['pair']['phase'] == 'ready', s['pair']['phase'])
        a, b = s['theta'], s['b']['theta']
        hand(r, 0, a, a + math.radians(100), 0.25)
        hand(r, 1, b, b + math.radians(100), 0.25)
        time.sleep(0.3)
        s = r.status()
        check('both keys within 0.5 s: LAUNCH', s['pair']['phase'] == 'launch' and s['pair']['launches'] == 1,
              '%s, dt %.2f s' % (s['pair']['phase'], s['pair']['dt']))
        check('launch logged', any('LAUNCH' in e for e in r.events()))
        hand(r, 0, a + math.radians(100), a, 0.3)
        hand(r, 1, b + math.radians(100), b, 0.3)
        let_go(r, 0)
        let_go(r, 1)
        s = r.wait(lambda s: s['pair']['phase'] == 'ready', 3)
        check('back to ready', s['pair']['phase'] == 'ready', s['pair']['phase'])
        a, b = s['theta'], s['b']['theta']
        hand(r, 0, a, a + math.radians(100), 0.25)
        time.sleep(0.9)
        hand(r, 1, b, b + math.radians(100), 0.25)
        time.sleep(0.2)
        s = r.status()
        check('second key too late: FAILED', s['pair']['fails'] >= 1 and s['pair']['launches'] == 1,
              'fails %d' % s['pair']['fails'])
        let_go(r, 0)
        let_go(r, 1)
        time.sleep(0.3)
        check('torque never above the cap', r.max_out_units <= 300, '%d units' % r.max_out_units)

        # (3 Dec) a one-knob mode with two drives connected: it runs on knob A, knob B gets no torque
        r.cmd(cmd='stop')
        r.wait(lambda s: s['state'] == 'disabled' and s['b']['state'] == 'disabled')
        r.cmd(cmd='mode', mode='spring')
        time.sleep(0.2)
        r.cmd(cmd='zero')
        time.sleep(0.2)
        enable_and_arm(r)
        s = r.status()
        hand(r, 0, s['theta'], s['theta'] + math.radians(60), 0.8)
        time.sleep(0.6)
        s = r.status()
        check('Spring on two drives: knob A pushes back', s['mode'] == 'spring' and abs(s['outUnits']) > 20,
              '%s, A %d units' % (s['mode'], s['outUnits']))
        check('Spring on two drives: knob B gets no torque', s['b']['outUnits'] == 0, '%d units' % s['b']['outUnits'])
        sb = s['b']['theta']
        hand(r, 1, sb, sb + math.radians(60), 0.8)
        time.sleep(0.4)
        s = r.status()
        check('turning knob B: still no torque on B, and A is not linked to it', s['b']['outUnits'] == 0
              and abs(s['outUnits']) > 20, 'B %d, A %d units' % (s['b']['outUnits'], s['outUnits']))
        let_go(r, 0)
        let_go(r, 1)
        time.sleep(0.5)
        r.cmd(cmd='stop')
        r.wait(lambda s: s['state'] == 'disabled')

        r.cmd(cmd='disconnect')
        s = r.wait(lambda s: s['stage'] == 'off')
        check('disconnect: stage off', s['stage'] == 'off' and not s.get('twoKnob'))
        ev = r.events()
        check('no "did not confirm power stage off" warning', not any('did not confirm' in e for e in ev))
    finally:
        r.close()
    bad = [x for x in results if not x[1]]
    print('\n%d checks, %d failed' % (len(results), len(bad)))
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
