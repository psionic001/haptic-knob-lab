"""
v0.4.0 direction check against the FAKE drive(s), real worker process (no hardware, no network traffic).
  - stage 2 is refused until the check passes; a manual Normal/Reversed change needs the check again
  - clockwise sets the direction, anticlockwise confirms it; it passes by itself (no question)
  - a factory-set drive reading backwards asks for one more clockwise turn, then is set to Reversed
  - two knobs: each in turn; turning the wrong knob is pointed out
  - "today + same drives": a check from yesterday, or with a different drive setting, is not accepted
Run:  python tools/dircheck_test.py
"""
import datetime
import math
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
from fake_e2e import Rig, check as _check, results  # noqa: E402


def check(name, ok, detail=''):
    _check(name, ok, str(detail) if detail not in ('', None) else '')
import rt_worker  # noqa: E402

D2R = math.pi / 180


def turn(r, deg, knob=0, secs=0.4):
    """Hand on the knob, turn it by deg (app frame, + = clockwise as the app sees it), let go."""
    s = r.status()
    th = (s['b']['theta'] if knob else s['theta'])
    n = max(1, int(secs / 0.016))
    for i in range(1, n + 1):
        r.cmd(cmd='hand', knob=knob, held=True, target=th + deg * D2R * i / n, w=deg * D2R / secs)
        time.sleep(0.016)
    time.sleep(0.25)
    r.cmd(cmd='hand', knob=knob, held=False, target=th + deg * D2R)
    time.sleep(0.25)


def dc(r):
    return r.status()['dirCheck']


def run_check(r, knobs, hw_signs=None):
    """Clockwise then anticlockwise on each knob. hw_signs: -1 for a fake drive that counts clockwise negative
    (the hand command is in the app frame, so before the check the app frame is the drive's)."""
    r.cmd(cmd='dirCheck', action='start')
    r.wait(lambda s: s['dirCheck'].get('running'))
    for k in range(knobs):
        sgn_before = (hw_signs or [1, 1])[k]
        turn(r, 45 * sgn_before, k)                 # a real clockwise turn
        if sgn_before < 0:                          # a factory-set drive reading backwards: asked once more
            turn(r, 45 * sgn_before, k)
        r.wait(lambda s: s['dirCheck'].get('phase') != 'cw' or s['dirCheck'].get('knob') != k, 2)
        turn(r, -45, k)                             # now in the corrected frame: anticlockwise
        r.wait(lambda s: s['dirCheck']['ok'] or s['dirCheck'].get('knob', 0) > k, 2)


def main():
    # ---- one knob, factory direction
    r = Rig({'skip_dircheck': False})
    try:
        r.cmd(cmd='connect', fake=True)
        s = r.wait(lambda s: s['stage'] == 'look')
        time.sleep(0.3)
        check('fake drive: direction not yet checked', not s['dirCheck']['ok'])
        r.cmd(cmd='listen')
        time.sleep(0.4)
        s = r.status()
        check('stage 2 refused before the check', s['stage'] == 'look'
              and any('Direction check first' in e.get('text', e.get('msg', str(e))) if isinstance(e, dict) else 'Direction check first' in str(e)
                      for e in s['events']), s['stage'])
        r.cmd(cmd='dirCheck', action='start')
        s = r.wait(lambda s: s['dirCheck'].get('running'))
        check('check starts at clockwise', s['dirCheck'].get('phase') == 'cw')
        turn(r, 45)
        s = r.wait(lambda s: s['dirCheck'].get('phase') == 'ccw', 2)
        check('clockwise found, factory direction kept (Normal)', s['dirCheck'].get('phase') == 'ccw'
              and not s['units'].get('reversed'), s['dirCheck'])
        turn(r, 45)
        s = r.status()
        check('clockwise again is pointed out', 'clockwise again' in s['dirCheck'].get('hint', ''), s['dirCheck'].get('hint'))
        turn(r, -45)
        s = r.wait(lambda s: s['dirCheck']['ok'], 2)
        check('anticlockwise -> passes by itself, no question', s['dirCheck']['ok'] and not s['dirCheck'].get('running')
              and not s['units'].get('reversed'), s['dirCheck'])
        r.cmd(cmd='dirCheck', action='start')
        r.wait(lambda s: s['dirCheck'].get('running'))
        r.cmd(cmd='dirCheck', action='cancel')
        time.sleep(0.3)
        check('a cancelled re-check keeps the earlier pass', r.status()['dirCheck']['ok'])
        r.cmd(cmd='reverse', on=True)
        time.sleep(0.3)
        check('a manual direction change needs the check again', not r.status()['dirCheck']['ok'])
        r.cmd(cmd='reverse', on=False)
        run_check(r, 1)
        r.wait(lambda s: s['dirCheck']['ok'], 2)
        r.cmd(cmd='listen')
        s = r.wait(lambda s: s['stage'] == 'listen', 3)
        check('stage 2 allowed after the check', s['stage'] == 'listen', s['stage'])
        r.cmd(cmd='disconnect')
        r.wait(lambda s: s['stage'] == 'off', 5)
        r.cmd(cmd='connect', fake=True)
        s = r.wait(lambda s: s['stage'] == 'look')
        check('a new fake session asks again', not s['dirCheck']['ok'])
    finally:
        r.close()

    # ---- a drive that counts clockwise as negative: the check sets Reversed by itself
    r = Rig({'skip_dircheck': False, 'fake_reversed': True})
    try:
        r.cmd(cmd='connect', fake=True)
        r.wait(lambda s: s['stage'] == 'look')
        time.sleep(0.3)
        r.cmd(cmd='dirCheck', action='start')
        r.wait(lambda s: s['dirCheck'].get('running'))
        turn(r, -45)
        s = r.status()
        check('factory drive reading backwards: asked to turn clockwise once more', s['dirCheck'].get('phase') == 'cw'
              and 'CLOCKWISE' in s['dirCheck'].get('hint', '') and not s['units'].get('reversed'), s['dirCheck'])
        turn(r, -45)
        s = r.wait(lambda s: s['dirCheck'].get('phase') == 'ccw', 2)
        check('second clockwise agrees: Reversed set by the check', s['units'].get('reversed') is True, s['dirCheck'])
        check('and the user is told it is unusual (C00.01 / 607E named)',
              any('BACKWARDS' in str(e) and 'C00.01' in str(e) for e in s['events']))
        turn(r, -45)
        s = r.wait(lambda s: s['dirCheck']['ok'], 2)
        check('anticlockwise then passes', s['dirCheck']['ok'])
        r.cmd(cmd='listen')
        s = r.wait(lambda s: s['stage'] == 'listen', 3)
        check('then stage 2 is allowed', s['stage'] == 'listen')
    finally:
        r.close()

    # ---- two knobs
    r = Rig({'skip_dircheck': False})
    try:
        r.cmd(cmd='connect', fake=True, pair=True)
        r.wait(lambda s: s['stage'] == 'look' and s.get('twoKnob'))
        time.sleep(0.3)
        r.cmd(cmd='dirCheck', action='start')
        r.wait(lambda s: s['dirCheck'].get('running'))
        turn(r, 45, knob=1)
        s = r.status()
        check('two knobs: turning B first is pointed out', 'knob B' in s['dirCheck'].get('hint', '')
              and s['dirCheck'].get('knob') == 0 and s['dirCheck'].get('phase') == 'cw', s['dirCheck'])
        r.cmd(cmd='dirCheck', action='cancel')
        time.sleep(0.2)
        run_check(r, 2)
        s = r.wait(lambda s: s['dirCheck']['ok'], 2)
        check('two knobs: check passed, both Normal', s['dirCheck']['ok'] and s['dirCheck']['n'] == 2
              and s['dirCheck']['reversed'] == [False, False])
        r.cmd(cmd='listen')
        s = r.wait(lambda s: s['stage'] == 'listen', 3)
        check('two knobs: stage 2 allowed', s['stage'] == 'listen')
    finally:
        r.close()

    # ---- "today, same drives" (the saved-file rule, without a process)
    w = object.__new__(rt_worker.Worker)
    w.opts, w.pairs = {}, False
    w.info = {'Polarity 607E': 0, 'C00.01 forward direction': 0, 'U42.10 drive model code': 1, 'U42.11 motor model code': 2}
    w.info2 = {}
    today = datetime.date.today().isoformat()
    yday = (datetime.date.today() - datetime.timedelta(days=1)).isoformat()
    w.units = {'dir_checked': {'date': today, 'n': 1, 'fp': w.dir_fingerprint()}}
    check('saved check from today, same drive: accepted', w.dir_ok())
    w.units = {'dir_checked': {'date': yday, 'n': 1, 'fp': w.dir_fingerprint()}}
    check('saved check from yesterday: asked again', not w.dir_ok())
    w.units = {'dir_checked': {'date': today, 'n': 1, 'fp': w.dir_fingerprint()}}
    w.info = dict(w.info, **{'C00.01 forward direction': 1})
    check('drive direction setting changed since: asked again', not w.dir_ok())
    w.info = dict(w.info, **{'C00.01 forward direction': 0})
    w.pairs, w.info2 = True, dict(w.info)
    check('one-knob check does not count for two knobs', not w.dir_ok())
    w.units = {}
    check('nothing saved (a new user): asked', not w.dir_ok())

    bad = [n for n, ok, _ in results if not ok]
    print('\n%d checks, %d failed' % (len(results), len(bad)))
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    import multiprocessing as mp
    mp.freeze_support()
    main()
