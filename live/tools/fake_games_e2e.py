"""
v0.6.0 Games, end to end against TWO fake drives (no hardware): the real worker process and the same 'game'
commands the screen's games send. Checks: a game wall on knob A pushes back once the hand goes past it, a game
spring on knob B pulls towards its centre, nothing is felt before a touch, STOP takes all torque off, leaving the
game (reset) takes the feel away, and bad values in a 'game' command are ignored safely.
Run:  python tools/fake_games_e2e.py
"""
import math
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
from fake_e2e import Rig, check, results  # noqa: E402
from fake_pair_e2e import to_feel, enable_and_arm, hand, let_go  # noqa: E402


def main():
    r = Rig()
    try:
        r.wait(lambda s: s['stage'] == 'off')
        r.cmd(cmd='connect', fake=True, pair=True)
        r.wait(lambda s: s['stage'] == 'look')
        r.cmd(cmd='mode', mode='pair')
        to_feel(r, {'kind': 5, 'game': 3})
        r.cmd(cmd='game', reset=True, A={'lo': -0.3, 'hi': 0.3, 'wk': 0.8}, B={'k': 1.0, 'x0': 0.0})
        time.sleep(0.2)
        s = r.status()
        check('no torque on either before a touch', s['outUnits'] == 0 and s['b']['outUnits'] == 0,
              '%s / %s' % (s['outUnits'], s['b']['outUnits']))
        s = enable_and_arm(r)
        check('a touch arms both knobs in a game', s['state'] == 'active' and s['b']['state'] == 'active')
        th = s['theta']
        hand(r, 0, th, s['zero'] + 0.45, 0.6)                  # push A 0.15 rad past its 'hi' wall
        time.sleep(0.4)
        s = r.status()
        check('game wall on A pushes back (negative torque)', s['outUnits'] < -20, str(s['outUnits']))
        thb = s['b']['theta']
        hand(r, 1, thb, s['b']['zero'] + 0.3, 0.5)              # B against its game spring
        time.sleep(0.4)
        s = r.status()
        check('game spring on B pulls back to its centre', s['b']['outUnits'] < -20, str(s['b']['outUnits']))
        r.cmd(cmd='game', A={'k': 'bad', 'x0': 1e12, 'lo': 'x', 'wk': -5})
        time.sleep(0.3)
        s = r.status()
        check('bad values in a game command: still running, no fault', s['state'] == 'active' and not s.get('fault'),
              s['state'])
        r.cmd(cmd='game', reset=True)
        time.sleep(0.3)
        s = r.status()
        check('reset (leaving the game) takes the feel away', abs(s['outUnits']) < 15 and abs(s['b']['outUnits']) < 15,
              '%s / %s' % (s['outUnits'], s['b']['outUnits']))
        r.cmd(cmd='game', A={'hi': 0.3, 'lo': -0.3, 'wk': 0.8})
        time.sleep(0.3)
        r.cmd(cmd='stop')
        s = r.wait(lambda s: s['state'] == 'stopped')
        time.sleep(0.2)
        s = r.status()
        check('STOP: no torque on either knob', s['outUnits'] == 0 and s['b']['outUnits'] == 0,
              '%s / %s' % (s['outUnits'], s['b']['outUnits']))
        let_go(r, 0); let_go(r, 1)
        r.cmd(cmd='disconnect')
        r.wait(lambda s: s['stage'] == 'off')
        check('clean disconnect', True)
    finally:
        r.close()
    bad = [x for x in results if not x[1]]
    print('%d checks, %d failed' % (len(results), len(bad)))
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
