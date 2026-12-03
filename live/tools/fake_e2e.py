"""
End-to-end test of the live pipeline against the FAKE drive (no hardware, no network traffic).
Starts the real worker process, sends the same commands the screen sends, and checks each
stage and safety rule. Run:  python tools/fake_e2e.py
"""
import json
import math
import multiprocessing as mp
import os
import sys
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import rt_worker  # noqa: E402

TAU = 2 * math.pi
results = []


def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('PASS ' if ok else 'FAIL ') + name + ('  -- ' + detail if detail else ''))


class Rig:
    def __init__(self, opts=None):
        self.q = mp.Queue()
        self.tel = rt_worker.TelemetryBuffer(create=True)
        self.hb = mp.Value('d', 0.0, lock=False)
        self.hb_on = True
        opts = dict({'skip_dircheck': True}, **(opts or {}))   # v0.4.0: tools/dircheck_test.py tests the check itself
        self.p = mp.Process(target=rt_worker.main, args=(self.q, self.tel.name, self.hb, opts), daemon=True)
        self.p.start()
        self.run = True
        self.max_torque = 0.0
        self.max_out_units = 0
        threading.Thread(target=self._beat, daemon=True).start()

    def _beat(self):
        while self.run:
            if self.hb_on:
                self.hb.value = time.perf_counter()
            s = self.status()
            if s and s.get('drive'):
                self.max_torque = max(self.max_torque, abs(s['drive']['torquePct']))
                self.max_out_units = max(self.max_out_units, abs(s.get('outUnits', 0)))
            time.sleep(0.016)

    def cmd(self, **m):
        self.q.put(m)

    def status(self):
        raw = self.tel.read()
        return json.loads(raw) if raw else None

    def wait(self, pred, timeout=5.0):
        t0 = time.time()
        while time.time() - t0 < timeout:
            s = self.status()
            if s and pred(s):
                return s
            time.sleep(0.02)
        return self.status()

    def hand_move(self, start, end, seconds, hold=True):
        n = max(1, int(seconds / 0.016))
        for i in range(1, n + 1):
            self.cmd(cmd='hand', held=True, target=start + (end - start) * i / n,
                     w=(end - start) / seconds if i < n else 0.0)
            time.sleep(0.016)
        if not hold:
            self.cmd(cmd='hand', held=False, target=end)

    def events(self):
        s = self.status()
        return [e['text'] for e in s['events']] if s else []

    def close(self):
        self.cmd(cmd='disconnect')
        self.cmd(cmd='quit')
        self.p.join(3)
        self.run = False
        if self.p.is_alive():
            self.p.terminate()
        self.tel.close(unlink=True)


def last_stop(r):
    ev = [e for e in r.events() if e.startswith('STOP')]
    return ev[-1] if ev else ''


def speed_session():
    """v0.2.15: a session with speed mode on (CSV through the fake drive's own speed loop)."""
    r = Rig()
    try:
        r.wait(lambda s: s['stage'] == 'off')
        r.cmd(cmd='connect', fake=True)
        r.wait(lambda s: s['stage'] == 'look')
        r.cmd(cmd='listen', speedLoop={'on': True, 'hz': 400})          # 400 asked: must be held to 50
        s = r.wait(lambda s: s['stage'] == 'listen')
        sl = s.get('speedLoop') or {}
        check('speed mode: gain clamped to the 50 Hz maximum', sl.get('hz') == 50, str(sl))
        th0 = s['theta']
        r.cmd(cmd='measureStart')
        time.sleep(0.1)
        r.hand_move(th0, th0 + TAU, 1.5, hold=True)
        time.sleep(0.3)
        r.cmd(cmd='measureEnd', turns=1)
        r.wait(lambda s: s['units'].get('verified'))
        r.cmd(cmd='hand', held=False, target=0)
        r.wait(lambda s: s['link']['healthyS'] > 3.2, 6)
        r.cmd(cmd='settings', capPct=20)
        r.cmd(cmd='mode', mode='drag')
        r.cmd(cmd='settings', params={'drag': {'amount': 200}})
        r.cmd(cmd='feel', checklist=True)
        r.wait(lambda s: s['stage'] == 'feel')
        r.cmd(cmd='enable')
        s = r.wait(lambda s: s['state'] == 'waiting', 2)
        th = s['theta']
        r.hand_move(th, th + math.radians(10), 0.3)
        r.hand_move(th + math.radians(10), th + 2 * TAU, 2.0)            # ~ 57 rpm
        s = r.status()
        check('speed mode drag: CSV on, drive resists the hand',
              s['state'] == 'active' and s.get('csv') and s['drive']['torquePct'] * s['w'] < 0,
              'csv %s, w %.1f rad/s, drive %.1f %%, target %.0f rpm, D %.3f'
              % (s.get('csv'), s['w'], s['drive']['torquePct'], s.get('speedTargetRpm', 0), s.get('speedDamping', 0)))
        r.cmd(cmd='hand', held=False, target=0)
        time.sleep(1.0)
        a = r.status()['theta']
        time.sleep(1.0)
        s = r.status()
        check('speed mode drag: let go -> knob stays put (no self-spin), still active',
              abs(math.degrees(s['theta'] - a)) < 1 and s['state'] == 'active',
              'moved %.2f deg in 1 s, state %s %s' % (math.degrees(s['theta'] - a), s['state'], s.get('stopReason', '')))
        check('speed mode: drive torque never above the 20 % cap', r.max_torque <= 20.5, '%.1f %%' % r.max_torque)
        r.cmd(cmd='disconnect')
        s = r.wait(lambda s: s['stage'] == 'off', 4)
        check('speed mode: disconnect -> stage off', s['stage'] == 'off')
    finally:
        r.close()


def full_power_and_filter_session():
    """v0.3.6: the full-power unlock and the C01.03 torque-filter test option (fake drive)."""
    r = Rig()
    try:
        r.wait(lambda s: s['stage'] == 'off')
        r.cmd(cmd='connect', fake=True)
        r.wait(lambda s: s['stage'] == 'look')
        r.cmd(cmd='listen', torqueFilterHz=200)
        s = r.wait(lambda s: s['stage'] == 'listen')
        check('torque filter test: 200 Hz accepted and logged', s.get('torqueFilterHz') == 200
              and any(e.startswith('Torque filter test: C01.03 set to 200 Hz') for e in r.events()), str(s.get('torqueFilterHz')))
        r.cmd(cmd='settings', capPct=80)
        r.cmd(cmd='mode', mode='flywheel')
        time.sleep(0.2)
        s = r.status()
        check('locked: an 80 % cap is held to 50 %', s.get('capUnits') == 500 and not s.get('capUnlocked'), str(s.get('capUnits')))
        r.cmd(cmd='settings', capUnlock=True, capPct=80)
        time.sleep(0.2)
        s = r.status()
        check('unlocked: Flywheel gets 80 %, and it is logged', s.get('capUnits') == 800 and s.get('capUnlocked')
              and any(e.startswith('FULL POWER unlocked') for e in r.events()), str(s.get('capUnits')))
        r.cmd(cmd='mode', mode='spring')
        time.sleep(0.2)
        # 3 Dec (psionic001: "Full power unlock should be universal"): Spring gets the full cap too now
        check('unlocked: Spring gets 80 % too (universal)', r.status().get('capUnits') == 800, str(r.status().get('capUnits')))
        r.cmd(cmd='mode', mode='flywheel')
        r.cmd(cmd='settings', capUnlock=False, capPct=80)
        time.sleep(0.2)
        s = r.status()
        check('locked again: back to 50 %', s.get('capUnits') == 500 and not s.get('capUnlocked'), str(s.get('capUnits')))
        r.cmd(cmd='disconnect')
        s = r.wait(lambda s: s['stage'] == 'off')
        check('torque filter test cleared on Disconnect', not s.get('torqueFilterHz'), str(s.get('torqueFilterHz')))
    finally:
        r.close()


def main():
    r = Rig()
    try:
        s = r.wait(lambda s: s['stage'] == 'off')
        check('worker starts in stage off', s and s['stage'] == 'off')

        r.cmd(cmd='connect', fake=True)
        s = r.wait(lambda s: s['stage'] == 'look')
        check('stage 1 look', s['stage'] == 'look', s['info'].get('Device name', ''))

        r.cmd(cmd='enable')
        time.sleep(0.2)
        s = r.status()
        check('ENABLE refused in stage 1', s['state'] == 'disabled')

        r.cmd(cmd='listen')
        s = r.wait(lambda s: s['stage'] == 'listen')
        s = r.status()
        check('counts per turn come from the drive (131072, gear ratio 1:1), no one-turn check',
              s['units'].get('verified') and s['units'].get('counts_per_rev') == 131072, str(s['units']))

        # Units check: one turn by "hand"
        th0 = s['theta']
        r.cmd(cmd='measureStart')
        time.sleep(0.1)
        r.hand_move(th0, th0 + TAU, 1.5, hold=True)
        time.sleep(0.3)
        r.cmd(cmd='measureEnd', turns=1)
        s = r.wait(lambda s: s['units'].get('verified'))
        check('one-turn units check verifies 131072', s['units'].get('counts_per_rev') == 131072,
              str(s['units'].get('measured_per_turn')))
        r.cmd(cmd='hand', held=False, target=0)

        s = r.wait(lambda s: s['link']['healthyS'] > 3.2, 6)
        g = s['link']['gaps']
        check('1 kHz loop healthy for 3 s', s['link']['healthyS'] > 3.0,
              'max gap %d us, mean %.0f us, >1.5 ms: %d of %d, lost %d, rt priority %s'
              % (g['max_us'], g['mean_us'], g['over1_5ms'], g['n'], s['link']['lost'], s['link']['rt']))

        # Shadow enable in stage 2: Controller runs but drive receives nothing
        r.cmd(cmd='settings', capPct=20, mode='spring')
        r.cmd(cmd='mode', mode='spring')
        r.cmd(cmd='enable')
        th = r.status()['theta']
        r.hand_move(th, th + math.radians(60), 0.5)
        s = r.status()
        check('stage 2 shadow: controller active, drive torque stays 0',
              s['state'] == 'active' and abs(s['drive']['torquePct']) < 0.05 and abs(s['outUnits']) > 0,
              'shadow out %d units, drive %.1f %%' % (s['outUnits'], s['drive']['torquePct']))
        r.cmd(cmd='hand', held=False, target=0)
        r.cmd(cmd='stop')
        time.sleep(0.3)

        r.cmd(cmd='feel', checklist=False)
        time.sleep(0.2)
        check('stage 3 refused without checklist', r.status()['stage'] == 'listen')
        r.cmd(cmd='feel', checklist=True)
        s = r.wait(lambda s: s['stage'] == 'feel')
        check('stage 3 feel (OP, power stage off)', s['stage'] == 'feel' and s['drive']['state'] == 'Ready to switch on',
              s['drive']['state'])

        r.cmd(cmd='enable')
        s = r.wait(lambda s: s['drive']['state'] == 'Operation enabled' and s['state'] == 'waiting')
        check('ENABLE: drive on, controller waiting for touch', s['state'] == 'waiting', s['drive']['state'])
        time.sleep(0.5)
        s = r.status()
        check('no torque and no motion before a hand touches it',
              s['outUnits'] == 0 and abs(s['w']) < 0.01, 'out %d, w %.3f' % (s['outUnits'], s['w']))

        th = s['theta']
        r.hand_move(th, th + math.radians(90), 0.8)
        time.sleep(0.6)
        s = r.status()
        rel = math.degrees(s['theta'] - s['zero'])
        check('spring: active, pulling back while held at ~90 deg',
              s['state'] == 'active' and s['outUnits'] < 0 and s['drive']['torquePct'] < 0,
              'angle %.1f deg, cmd %d units, drive %.1f %%' % (rel, s['outUnits'], s['drive']['torquePct']))
        r.cmd(cmd='hand', held=False, target=0)
        s = r.wait(lambda s: abs(math.degrees(s['theta'] - s['zero'])) < 2 and abs(s['w']) < 0.2, 3)
        check('spring returns to zero when released', abs(math.degrees(s['theta'] - s['zero'])) < 2,
              'angle %.2f deg' % math.degrees(s['theta'] - s['zero']))

        # Heartbeat loss
        r.hb_on = False
        s = r.wait(lambda s: s['state'] == 'stopped', 2)
        check('screen heartbeat lost -> STOP', s['state'] == 'stopped' and s['drive']['target'] == 'off',
              last_stop(r))
        r.hb_on = True
        time.sleep(0.1)
        s = r.wait(lambda s: s['drive']['state'] == 'Ready to switch on', 1)
        check('power stage switched off after stop', s['drive']['state'] == 'Ready to switch on', s['drive']['state'])

        def re_enable_and_touch(deg=20):
            r.cmd(cmd='enable')
            s = r.wait(lambda s: s['state'] == 'waiting', 2)
            th = s['theta']
            r.hand_move(th, th + math.radians(deg), 0.3)
            return r.wait(lambda s: s['state'] == 'active', 1)

        # Drive fault
        s = re_enable_and_touch()
        r.cmd(cmd='test', what='fault')
        s = r.wait(lambda s: s['state'] == 'stopped', 1)
        check('drive fault -> STOP with fault name', 'Er06.0' in s['stopReason'], s['stopReason'])
        r.cmd(cmd='enable')
        time.sleep(0.3)
        check('ENABLE refused while drive in fault', r.status()['drive']['state'] == 'Fault')
        r.cmd(cmd='faultReset')
        s = r.wait(lambda s: s['drive']['state'] != 'Fault', 1)
        check('Er06.0 is not resettable (needs power cycle), as on the real drive',
              s['drive']['state'] == 'Fault', s['drive']['state'])
        # simulate the power cycle on the fake drive
        r.cmd(cmd='back')
        r.wait(lambda s: s['stage'] == 'listen', 2)
        r.cmd(cmd='disconnect')
        r.wait(lambda s: s['stage'] == 'off', 2)
        r.cmd(cmd='connect', fake=True)
        r.wait(lambda s: s['stage'] == 'look')
        time.sleep(0.2)
        th0 = r.status()['theta']
        r.cmd(cmd='measureStart'); time.sleep(0.1)
        r.hand_move(th0, th0 - 2 * TAU, 2.0)
        time.sleep(0.3)
        print('     (2-turn check: start theta %.2f rad, now %.2f rad)' % (th0, r.status()['theta']))
        r.cmd(cmd='measureEnd', turns=2)
        r.cmd(cmd='hand', held=False, target=0)
        r.wait(lambda s: s['units'].get('verified'))
        r.cmd(cmd='listen')
        r.wait(lambda s: s['stage'] == 'listen')
        r.wait(lambda s: s['link']['healthyS'] > 3.2, 6)
        r.cmd(cmd='feel', checklist=True)
        s = r.wait(lambda s: s['stage'] == 'feel')
        check('reconnect after fault (simulated power cycle) reaches stage 3', s['stage'] == 'feel')
        r.cmd(cmd='settings', capPct=20)
        r.cmd(cmd='mode', mode='drag')

        # PC stall
        s = re_enable_and_touch()
        r.cmd(cmd='test', what='stall', ms=30)
        s = r.wait(lambda s: s['state'] == 'stopped', 1)
        check('PC loop stall 30 ms -> STOP', 'stalled' in s['stopReason'], s['stopReason'])

        # One lost frame must not switch the drive off (19 Nov: the worker sent "shutdown" after every lost
        # frame, so the drive dropped to Ready to switch on: every "switched off by itself" since 18 Nov)
        r.cmd(cmd='hand', held=False, target=0)
        time.sleep(0.2)
        s = re_enable_and_touch()
        for _ in range(3):
            r.cmd(cmd='test', what='drop', n=1)
            time.sleep(0.3)
        s = r.status()
        check('1 lost frame (x3) -> drive stays enabled, no STOP',
              s['state'] in ('active', 'waiting') and s['drive']['state'] == 'Operation enabled',
              '%s %s %s' % (s['state'], s['drive']['state'], s.get('stopReason')))
        r.cmd(cmd='test', what='drop', n=2)
        time.sleep(0.3)
        s = r.status()
        check('2 lost frames in a row -> still enabled', s['drive']['state'] == 'Operation enabled',
              '%s %s' % (s['drive']['state'], s.get('stopReason')))

        # Lost frames
        r.cmd(cmd='hand', held=False, target=0)
        time.sleep(0.2)
        s = re_enable_and_touch()
        r.cmd(cmd='test', what='drop', n=5)
        s = r.wait(lambda s: s['state'] == 'stopped', 1)
        check('5 lost frames -> STOP', 'frames lost' in s['stopReason'], s['stopReason'])

        # Overspeed with a free-spinning flick
        r.cmd(cmd='hand', held=False, target=0)
        r.cmd(cmd='mode', mode='free')
        r.cmd(cmd='settings', tripRpm=150)
        time.sleep(0.2)
        s = re_enable_and_touch()
        th = r.status()['theta']
        r.hand_move(th, th + 4 * TAU, 0.6)
        s = r.wait(lambda s: s['state'] == 'stopped', 1)
        check('hand spins it past the trip -> STOP', 'Overspeed' in s['stopReason'], s['stopReason'])
        r.cmd(cmd='hand', held=False, target=0)

        # STOP button
        r.cmd(cmd='settings', tripRpm=400)
        r.cmd(cmd='mode', mode='spring')
        time.sleep(1.0)
        s = re_enable_and_touch(40)
        r.cmd(cmd='stop')
        s = r.wait(lambda s: s['drive']['state'] == 'Ready to switch on', 1)
        check('STOP button -> power stage off', s['state'] == 'disabled' and s['drive']['state'] == 'Ready to switch on',
              s['drive']['state'])
        r.cmd(cmd='hand', held=False, target=0)

        check('drive torque never above the 20 % cap', r.max_torque <= 20.5,
              'max drive torque %.1f %%, max command %d units' % (r.max_torque, r.max_out_units))

        # Recorder: 1 s at 1 kHz, saved as a FAKE-labelled CSV
        r.cmd(cmd='record', seconds=1, label='e2e')
        s = r.wait(lambda s: s.get('recLast', '').endswith('FAKE-e2e.csv'), 4)
        name = s.get('recLast', '')
        path = os.path.join(os.path.dirname(HERE), 'recordings', name)
        time.sleep(0.5)
        rows = open(path, encoding='utf-8').read().splitlines() if name and os.path.exists(path) else []
        check('Record 1 s -> CSV with ~1000 rows of 1 ms data', 950 <= len(rows) - 2 <= 1001, '%s, %d rows' % (name, len(rows) - 2))
        if name and os.path.exists(path):
            os.remove(path)

        # Disconnect straight from stage 3 WITH the power stage on (the ErC1.2 case, 18 Nov)
        s = re_enable_and_touch(20)
        r.cmd(cmd='hand', held=False, target=0)
        enabled = s['drive']['state'] == 'Operation enabled'
        r.cmd(cmd='disconnect')
        s = r.wait(lambda s: s['stage'] == 'off', 4)
        evs = [e['text'] for e in s.get('events', [])]
        check('disconnect from stage 3 while enabled -> stage off, drive confirmed off first',
              enabled and s['stage'] == 'off' and not any('did not confirm' in e or 'did not reach PRE-OP' in e for e in evs),
              'was enabled: %s; %s' % (enabled, [e for e in evs if 'Disconnect' in e][-2:]))
    finally:
        r.close()
    speed_session()
    full_power_and_filter_session()
    # v0.3.3: every command the page sends must be on the server's list ('lock' wasn't: Safe Dial never re-locked)
    import re, server
    here = os.path.dirname(os.path.abspath(__file__))
    sent = set()
    for fn in ('app.js', 'live.js'):
        with open(os.path.join(here, '..', '..', 'app', fn), encoding='utf-8') as f:
            sent |= set(re.findall(r"cmd: '([A-Za-z]+)'", f.read()))
    missing = sorted(sent - server.ALLOWED)
    check('every command the page sends is accepted by the server (%d commands)' % len(sent), not missing, 'missing: %s' % missing)
    n_fail = sum(1 for x in results if not x[1])
    print('\n%d checks, %d failed' % (len(results), n_fail))
    return n_fail


if __name__ == '__main__':
    mp.freeze_support()
    sys.exit(1 if main() else 0)
