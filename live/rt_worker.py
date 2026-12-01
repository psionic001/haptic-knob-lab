"""
Haptic Knob Lab - real-time worker process.

Runs on its own (separate from the web server) so the 1 kHz loop is never held up by the
screen. Owns the drive link and the Controller.

Stages
  off     nothing open
  look    (stage 1) mailbox reads only: position, statusword, settings. The drive cannot be enabled.
  listen  (stage 2) 1 kHz cyclic exchange in SAFE-OP. The drive ignores every output in SAFE-OP,
          so no torque is possible. The Controller runs in SHADOW: it shows what it would send.
  feel    (stage 3) OP. ENABLE switches the power stage on; torque only after a hand turns the knob.

Safety in this file (on top of the Controller's own rules)
  - exactly one EtherCAT device on the cable, or nothing starts (drive_link.EcatBus)
  - per-cycle torque limits 60E0h/60E1h = cap (6072h is never written: on this drive SDO writes
    are stored permanently, measured 18 Nov 2026; see drive_link LEDGER)
  - closing the server window puts drive settings back before the process ends (console handler)
  - 1 kHz recorder + black box: the last seconds are saved to recordings/ on any unexpected stop
  - torque is sent only when the drive reports Operation enabled AND the Controller is active
  - screen heartbeat: no contact for 0.5 s -> stop
  - lost frames: 3 in a row -> stop; PC loop stall over 20 ms -> stop
  - drive fault, unexpected drive state change, encoder jump, torque above cap -> stop
  - stopping = zero torque and controlword 6 (power stage off)
"""
import collections
import ctypes
import datetime
import gc
import json
import math
import os
import queue
import threading
import struct
import time
import traceback

import hk_engine as hk
import drive_link as dl

HERE = os.path.dirname(os.path.abspath(__file__))
UNITS_FILE = os.path.join(HERE, 'drive_units.json')
LOG_DIR = os.path.join(HERE, 'logs')
REC_DIR = os.path.join(HERE, 'recordings')
REC_KEEP_S = 30
PERIOD_NS = 1_000_000
HB_TIMEOUT_S = 0.5
FEEL_HEALTHY_S = 3.0
PHASE_TARGET_NS = 500_000      # send frames mid-way between SYNC0 pulses


# ---------------------------------------------------------------------------------------------
class TelemetryBuffer:
    """Single-writer shared-memory mailbox. The writer never blocks."""
    SIZE = 1 << 17

    def __init__(self, name=None, create=False):
        from multiprocessing import shared_memory
        self.shm = shared_memory.SharedMemory(name=name, create=create, size=self.SIZE if create else 0)
        self.buf = self.shm.buf
        if create:
            struct.pack_into('<II', self.buf, 0, 0, 0)
        self.seq = 0

    @property
    def name(self):
        return self.shm.name

    def write(self, data: bytes):
        n = min(len(data), self.SIZE - 8)
        self.seq += 1
        struct.pack_into('<I', self.buf, 0, self.seq * 2 - 1)      # odd = writing
        struct.pack_into('<I', self.buf, 4, n)
        self.buf[8:8 + n] = data[:n]
        struct.pack_into('<I', self.buf, 0, self.seq * 2)          # even = complete

    def read(self):
        for _ in range(20):
            s1, n = struct.unpack_from('<II', self.buf, 0)
            if s1 % 2:
                continue
            data = bytes(self.buf[8:8 + n])
            s2 = struct.unpack_from('<I', self.buf, 0)[0]
            if s1 == s2:
                return data
        return None

    def close(self, unlink=False):
        self.buf = None
        self.shm.close()
        if unlink:
            try:
                self.shm.unlink()
            except Exception:
                pass


def load_units():
    try:
        with open(UNITS_FILE, encoding='utf-8') as f:
            u = json.load(f)
        if int(u.get('counts_per_rev', 0)) > 0:
            return u
    except Exception:
        pass
    return {'counts_per_rev': 131072, 'verified': False, 'note': 'datasheet value, not yet measured'}


def set_realtime():
    if os.name != 'nt':           # Linux (e.g. a Pi): real-time FIFO priority if allowed (root or CAP_SYS_NICE)
        try:
            os.sched_setscheduler(0, os.SCHED_FIFO, os.sched_param(80))
            return True
        except Exception:
            try:
                os.nice(-10)
            except Exception:
                pass
            return False
    try:
        k = ctypes.windll.kernel32
        k.SetPriorityClass(k.GetCurrentProcess(), 0x80)            # HIGH_PRIORITY_CLASS
        k.SetThreadPriority(k.GetCurrentThread(), 15)              # THREAD_PRIORITY_TIME_CRITICAL
        ctypes.windll.winmm.timeBeginPeriod(1)
        return True
    except Exception:
        return False


# ---------------------------------------------------------------------------------------------
class Worker:
    def __init__(self, cmd_q, shm_name, hb, opts):
        self.q = cmd_q
        self.tel = TelemetryBuffer(shm_name)
        self.hb = hb
        self.opts = opts
        self.stage = 'off'
        self.bus = None
        self.fake = False
        self.units = load_units()
        self.ctl = hk.Controller(hk.Const(counts_per_rev=int(self.units['counts_per_rev'])))
        self.events = collections.deque(maxlen=40)
        self.info = {}
        self.link = {}
        self.quit = False
        self.counts = None
        self.sw = 0
        self.fault = 0
        self.fault_text = ''
        self.tq = 0
        self.drive_target = 'off'
        self.enable_t0 = 0.0
        self.sync_count = 0
        self.reset_cycles = 0
        self.want_ctl_enable = False
        self.prev_ds = ''
        self.bad_wkc = 0
        self.lost_total = 0
        self.overruns = 0
        self.stalls = 0
        self.healthy_since = None
        self.gaps = collections.deque(maxlen=1000)
        self.last_cycle_ns = None
        self.next_ns = None
        self.toff = 0
        self.integral = 0
        self.phase_ns = 0
        self.over_cap_cycles = 0
        self.al_state = ''
        self.al_code = 0
        self.al_check_ns = 0
        self.last_pub = 0.0
        self.meas = None
        self.vel_limit = 1
        self.hand = {'held': False, 'from': 0.0, 'to': 0.0, 't0': 0.0, 'dt': 0.016, 'w': 0.0}
        self.out = dl.pack_out(cw=0, max_vel=1)
        self.rt_ok = set_realtime()
        os.makedirs(LOG_DIR, exist_ok=True)
        self.logf = open(os.path.join(LOG_DIR, datetime.datetime.now().strftime('session-%Y%m%d-%H%M%S.log')),
                         'a', encoding='utf-8')
        self.event('Worker started (real-time priority %s). Units: %d counts/turn%s.'
                   % ('on' if self.rt_ok else 'NOT available', self.units['counts_per_rev'],
                      '' if self.units.get('verified') else ' (not yet measured)'))
        self.pending = []            # drive settings an earlier session did not put back
        self.alert = ''              # red banner text for the screen
        self.rec = collections.deque(maxlen=REC_KEEP_S * 1000)
        self.rec_until = None        # perf_counter() when a requested recording ends
        self.rec_meta = {}
        self.rec_last = ''
        self.speed_loop = None       # v0.2.15: {'hz', 'Kv'} while speed mode is on for this session
        self.torque_filter_hz = None  # v0.3.6: C01.03 test value for this session (None = left alone)
        self.csv_push = 0            # cycles the drive has pushed WITH the motion in Drag/Non-Newtonian
        self.last_blackbox = 0.0
        self.quit_reason = ''
        self.closed_evt = threading.Event()
        self.install_close_handler()

    # -- helpers ---------------------------------------------------------------------------------
    def event(self, text, level='info'):
        t = datetime.datetime.now().strftime('%H:%M:%S')
        self.events.append({'t': t, 'level': level, 'text': text})
        try:
            self.logf.write('%s [%s] %s\n' % (t, level, text))
            self.logf.flush()
        except Exception:
            pass

    def install_close_handler(self):
        """Closing the black server window kills every process on that console. Catch it so the
        drive settings are put back first (Windows gives about 5 s)."""
        self._ctrl = None
        if os.name != 'nt':       # Linux: closing the terminal sends SIGHUP; kill sends SIGTERM
            import signal

            def on_sig(signum, frame):
                self.quit_reason = 'The server was stopped (signal %d)' % signum
                self.quit = True
            for sig in (signal.SIGHUP, signal.SIGTERM):
                try:
                    signal.signal(sig, on_sig)
                except Exception:
                    pass
            return
        try:
            proto = ctypes.WINFUNCTYPE(ctypes.c_int, ctypes.c_uint)

            def handler(ev):
                if ev in (0, 1):            # Ctrl+C / Ctrl+Break: the server sends disconnect itself
                    return 1
                self.quit_reason = 'The server window was closed'
                self.quit = True
                self.closed_evt.wait(4.0)
                return 1
            self._ctrl = proto(handler)
            ctypes.windll.kernel32.SetConsoleCtrlHandler(self._ctrl, True)
        except Exception as e:
            self.event('Window-close handler not installed: %s' % e, 'warn')

    # -- recorder -----------------------------------------------------------------------------------
    def rec_row(self, ok, send_units, gap):
        c = self.ctl
        self.rec.append((time.perf_counter_ns() // 1000, self.counts if self.counts is not None else 0,
                         c.theta - c.zero, c.w, send_units, self.sgn() * self.tq, self.sw, 1 if ok else 0,
                         (gap // 1000) if gap else 0, c.state, hk.to_rpm(c.vt) if c.csv else 0.0))

    def rec_save(self, seconds, label):
        rows = list(self.rec)[-int(seconds * 1000):]
        if not rows:
            return ''
        c = self.ctl
        meta = {'label': label, 'mode': c.mode, 'params': c.params.get(c.mode), 'capPct': c.capPct,
                'stage': self.stage, 'source': 'fake' if self.fake else 'drive', 'reversed': bool(self.units.get('reversed')),
                'counts_per_rev': self.units['counts_per_rev'], 'tripRpm': c.tripRpm, 'selfRpm': c.selfRpm,
                'speedLoop': self.speed_loop}
        name = datetime.datetime.now().strftime('rec-%Y%m%d-%H%M%S-') + ('FAKE-' if self.fake else '') + label + '.csv'
        os.makedirs(REC_DIR, exist_ok=True)
        path = os.path.join(REC_DIR, name)

        def write():
            try:
                with open(path, 'w', encoding='utf-8', newline='') as f:
                    f.write('# ' + json.dumps(meta) + '\n')
                    f.write('t_us,pos_counts,theta_rad,w_rad_s,cmd_units,drive_tq_units,statusword,frame_ok,gap_us,'
                            'ctl_state,speed_target_rpm\n')
                    t0 = rows[0][0]
                    for r in rows:
                        f.write('%d,%d,%.6f,%.5f,%d,%d,%d,%d,%d,%s,%.3f\n' % ((r[0] - t0,) + r[1:]))
            except Exception:
                pass
        threading.Thread(target=write, daemon=True).start()
        return name

    def blackbox(self, why):
        if self.stage in ('listen', 'feel', 'feel-wait', 'back-wait') and time.perf_counter() - self.last_blackbox > 2:
            self.last_blackbox = time.perf_counter()
            name = self.rec_save(3, 'blackbox')
            if name:
                self.event('Saved the last 3 s to recordings\\%s' % name)

    def stop_all(self, reason):
        """Zero torque, Controller stopped, power stage off."""
        if self.ctl.state in ('waiting', 'active') or reason:
            self.ctl.stop(reason)
        self.drive_target = 'off'
        self.want_ctl_enable = False
        if reason:
            self.event('STOP: ' + reason, 'warn')
            self.blackbox(reason)

    def rebuild_controller(self, cpr):
        old = self.ctl
        c = hk.Controller(hk.Const(counts_per_rev=int(cpr)))
        c.mode, c.params, c.sing = old.mode, old.params, old.sing
        c.capPct, c.tripRpm, c.selfRpm = old.capPct, old.tripRpm, old.selfRpm
        c.spd = old.spd
        self.ctl = c

    def sgn(self):
        """-1 when 'Reverse direction' is on: the app's angle and torque are the drive's, negated."""
        return -1 if self.units.get('reversed') else 1

    def save_units(self):
        if not self.fake:
            with open(UNITS_FILE, 'w', encoding='utf-8') as f:
                json.dump(self.units, f, indent=1)

    def cmd_reverse(self, on):
        if self.ctl.state in ('waiting', 'active') or self.drive_target == 'on':
            self.event('Press STOP before changing the direction.', 'warn')
            return
        self.units['reversed'] = bool(on)
        self.save_units()
        self.ctl.stop()
        self.ctl.prevTheta = None          # new angle frame: zero is taken again
        self.event('Direction set to %s. Turn the knob clockwise: the needle should now go clockwise too.'
                   % ('REVERSED' if on else 'normal'))

    def compute_vel_limit(self):
        cpr = self.units['counts_per_rev']
        v = int(self.ctl.tripRpm * 1.25 / 60 * cpr)
        factory = self.info.get('Max speed 607F')
        if isinstance(factory, int) and factory > 0:
            v = min(v, factory)          # never raise the drive's own limit
        self.vel_limit = max(1, v)

    # -- commands ------------------------------------------------------------------------------------
    def handle(self, m):
        c = m.get('cmd')
        ctl = self.ctl
        if c == 'settings':
            if 'capUnlock' in m and bool(m['capUnlock']) != ctl.capUnlocked:
                ctl.set_cap_unlock(bool(m['capUnlock']))           # v0.3.6 full-power unlock (Safety panel)
                if ctl.capUnlocked:
                    self.event('FULL POWER unlocked: cap up to %d %% (%.2f N.m) in %s. Other modes stay at %d %%.'
                               % (hk.Const.FULL_CAP_PCT, hk.Const.FULL_CAP_PCT / 100 * hk.Const.RATED_NM,
                                  ', '.join(hk.Const.FULL_CAP_MODES), hk.Const.HARD_CAP_PCT), 'warn')
                else:
                    self.event('Full power locked again: cap back to %d %% at most.' % hk.Const.HARD_CAP_PCT)
            if 'capPct' in m: ctl.set_cap(m['capPct'])
            if 'tripRpm' in m: ctl.tripRpm = int(hk.clamp(float(m['tripRpm']), 100, 600))
            if 'selfRpm' in m: ctl.selfRpm = int(hk.clamp(float(m['selfRpm']), 20, 300))
            for mid, vals in (m.get('params') or {}).items():
                if isinstance(vals, dict):
                    ctl.set_params(mid, vals)
            if isinstance(m.get('sing'), dict):
                ctl.set_sing(m['sing'])
            if 'grip' in m and self.fake and self.bus:
                self.bus.motor.set_grip(hk.clamp(float(m['grip']), 0.3, 10))
            self.compute_vel_limit()
        elif c == 'mode':
            ctl.set_mode(m.get('mode'))
            if ctl.spinBlock:
                self.event(ctl.notice, 'warn')
        elif c == 'zero':
            ctl.set_zero()
        elif c == 'resetI':
            ctl.reset_i()
        elif c == 'newNut':
            ctl.new_nut()
        elif c == 'lock':
            ctl.lock_safe()
        elif c == 'stop':
            self.stop_all('')
            self.event('STOP: ' + str(m['why'])[:80] if m.get('why') else 'STOP pressed',
                       'warn' if m.get('why') else 'info')
        elif c == 'enable':
            self.cmd_enable()
        elif c == 'hand' and self.fake and self.bus:
            self.cmd_hand(m)
        elif c == 'connect':
            self.cmd_connect(bool(m.get('fake')), m.get('ifname', ''))
        elif c == 'listen':
            self.cmd_listen(m)
        elif c == 'feel':
            self.cmd_feel(m)
        elif c == 'back':
            self.cmd_back()
        elif c == 'disconnect':
            self.cmd_disconnect()
        elif c == 'faultReset':
            self.cmd_fault_reset()
        elif c == 'measureStart':
            if self.counts is None:
                self.event('No position reading yet.', 'warn')
            else:
                self.meas = {'start': self.counts}
                self.event('Units check started at %d. Turn the knob a whole number of turns, then press Done.'
                           % self.counts)
        elif c == 'measureEnd':
            self.cmd_measure_end(m)
        elif c == 'test' and self.fake and self.bus:
            self.cmd_test(m)
        elif c == 'reverse':
            self.cmd_reverse(bool(m.get('on')))
        elif c == 'record':
            if self.stage in ('listen', 'feel', 'feel-wait', 'back-wait'):
                secs = hk.clamp(float(m.get('seconds', 5)), 1, REC_KEEP_S)
                self.rec_until = time.perf_counter() + secs
                self.rec_meta = {'seconds': secs, 'label': str(m.get('label') or self.ctl.mode)[:24]}
                self.event('Recording %d s (%s)...' % (secs, self.rec_meta['label']))
            else:
                self.event('Recording needs stage 2 or 3 (the 1 kHz link).', 'warn')
        elif c == 'restoreSettings':
            self.cmd_restore_settings()
        elif c == 'quit':
            self.quit = True

    def cmd_enable(self):
        if self.stage == 'listen':
            self.ctl.enable()
            self.event('ENABLE (shadow): the Controller runs, the drive receives nothing.')
        elif self.stage == 'feel':
            if self.fault:
                self.event('Drive is in fault. Use Fault reset first.', 'warn')
                return
            self.drive_target = 'on'
            self.enable_t0 = time.perf_counter()
            self.sync_count = 0
            self.want_ctl_enable = True
            self.event('ENABLE: switching the drive power stage on (zero torque until you turn the knob).')
        else:
            self.event('ENABLE needs stage 2 (shadow) or stage 3 (feel).', 'warn')

    def cmd_hand(self, m):
        h = self.hand
        now = time.perf_counter()
        held = bool(m.get('held'))
        tgt = float(m.get('target', 0.0))
        motor = self.bus.motor
        k = self.hand_k()                      # screen angles -> fake motor angles
        if held and not h['held']:
            h['from'] = h['to'] = k * motor.theta
            h['w'] = 0.0
        else:
            h['from'] = h['to'] if h['held'] else k * motor.theta
        dt = hk.clamp(now - h['t0'], 0.008, 0.05)
        if held:
            h['w'] = float(m.get('w', 0.0))        # hand speed as measured by the screen
            h['to'] = tgt
        h['dt'], h['t0'], h['held'] = dt, now, held
        motor.hand['held'] = held
        if not held:
            motor.hand['targetW'] = 0.0

    def hand_k(self):
        return self.sgn() * getattr(self.bus, 'hw_sign', 1)

    def step_hand(self):
        if not (self.fake and self.bus):
            return
        h, motor = self.hand, self.bus.motor
        motor.MAX_HAND = max(0.06, 0.95 * self.ctl.cap_nm())
        if h['held']:
            f = hk.clamp((time.perf_counter() - h['t0']) / h['dt'], 0, 1)
            k = self.hand_k()
            motor.hand['target'] = k * hk.lerp(h['from'], h['to'], f)
            motor.hand['targetW'] = k * h['w'] if f < 1 else 0.0

    def cmd_test(self, m):
        what = m.get('what')
        if what == 'fault':
            self.bus.inject_fault()
        elif what == 'drop':
            self.bus.drop_frames = int(m.get('n', 5))
        elif what == 'stall':
            self.bus.stall_ms = int(m.get('ms', 30))
        self.event('Fake-drive test: %s' % what)

    def cmd_connect(self, fake, ifname):
        if self.stage != 'off':
            return
        try:
            if fake:
                self.bus = dl.FakeBus(counts_per_rev=int(self.opts.get('fake_cpr', 131072)),
                                      reversed_hw=bool(self.opts.get('fake_reversed')))
            else:
                if not ifname:
                    raise RuntimeError('Choose the EtherCAT network adapter first.')
                self.bus = dl.EcatBus(ifname)
            self.fake = fake
            if fake:   # the fake drive never inherits (or overwrites) the real drive's saved units/direction
                self.units = {'counts_per_rev': 131072, 'verified': False, 'note': 'fake drive'}
                if self.ctl.C.COUNTS_PER_REV != 131072:
                    self.rebuild_controller(131072)
            self.ctl.stop()
            self.ctl.prevTheta = None          # fresh angle reference for the new session
            self.counts = None
            self.fault, self.fault_text, self.sw, self.tq = 0, '', 0, 0
            self.lost_total = self.overruns = self.stalls = 0
            self.gaps.clear()
            self.hand = {'held': False, 'from': 0.0, 'to': 0.0, 't0': 0.0, 'dt': 0.016, 'w': 0.0}
            ident = self.bus.open()
            self.info = self.bus.read_info()
            self.stage = 'look'
            self.compute_vel_limit()
            self.event('Stage 1 (look): connected to %s "%s". Reading only.' % (self.bus.kind, ident.get('name')))
            self.alert = ''
            self.pending = []
            if not self.fake:
                self.pending = self.bus.pending_changes()
                if self.pending:
                    txt = '; '.join('%s is %s, your setting is %s' % (x['name'], x['now'], x['original'])
                                    for x in self.pending)
                    self.alert = 'An earlier session did not put drive settings back: ' + txt + '.'
                    self.event(self.alert + ' Press "Put back drive settings".', 'error')
            c620 = self.info.get('C06.20 runaway protection')
            if c620 == 1 and not self.fake:
                self.event('C06.20 runaway protection is ON. Stage 2 turns it off while the app runs '
                           '(the drive stores this, so your setting is recorded first) and Disconnect puts it back, '
                           'unless "Leave C06.20 alone" is ticked.')
        except Exception as e:
            self.event('Connect failed: %s' % e, 'error')
            self.close_bus()

    def cmd_listen(self, m=None):
        if self.stage != 'look':
            return
        leave = bool((m or {}).get('leaveRunaway'))
        if leave and any(x.get('name', '').startswith('C06.20') for x in (self.pending or [])):
            self.event('C06.20 test: an earlier session left C06.20 changed. Press "Put back drive settings" '
                       'first, so the test runs on your own setting.', 'warn')
            return
        try:
            # v0.2.15 speed mode: the drive's own speed loop does Drag, Non-Newtonian and Learn PID's D.
            sl = (m or {}).get('speedLoop') or {}
            speed = None
            if sl.get('on'):
                hz = hk.clamp(float(sl.get('hz') or 25), 5, 50)
                speed = {'gain_units': int(round(hz * 10))}
            # v0.3.6 torque-filter test: C01.03 at 200 or 400 Hz for this session (put back on Disconnect)
            tf = (m or {}).get('torqueFilterHz')
            tf = int(tf) if tf in dl.TORQUE_FILTER_CHOICES else None
            self.bus.start_cyclic(hk.Const.FULL_CAP_PCT * 10, leave_runaway=leave, speed_loop=speed, torque_filter_hz=tf)
            self.torque_filter_hz = tf
            if tf:
                self.event('Torque filter test: C01.03 set to %d Hz for this session (yours is put back on Disconnect; '
                           'check the log says "put back ... (confirmed)").' % tf, 'warn')
            if speed:
                ratio = self.info.get('C00.06 load inertia ratio (%)')
                ratio = (ratio / 100) if isinstance(ratio, int) else 1.0
                kv = dl.speed_kv(speed['gain_units'] / 10, ratio)
                self.speed_loop = {'hz': speed['gain_units'] / 10, 'Kv': kv, 'ratio': ratio}
                self.ctl.set_speed_loop(kv, dl.SPEED_TI_MAX / 1e5)
                self.event('Speed mode ON: Drag, Non-Newtonian and Learn PID use the drive\'s own speed loop at '
                           '%.0f Hz (C01.01), integral %d ms (C01.02). Full drag = %.3f N.m per rad/s (assumed; '
                           'the app-only limit is %.3f). Other modes run as before.'
                           % (self.speed_loop['hz'], dl.SPEED_TI_MAX // 100, kv, self.ctl.C.C_STABLE))
            else:
                self.speed_loop = None
                self.ctl.set_speed_loop(None)
            self.stage = 'listen'
            self.drive_target = 'off'
            self.ctl.stop()
            self.ctl.prevTheta = None
            self.healthy_since = time.perf_counter()
            self.last_cycle_ns = None
            self.next_ns = time.perf_counter_ns() + PERIOD_NS
            gc.disable()
            self.event('Stage 2 (listen): 1 kHz exchange running in SAFE-OP. The drive ignores outputs here. '
                       'Torque limit is sent every cycle (= your cap).')
            if getattr(self.bus, 'runaway_note', ''):
                self.event(self.bus.runaway_note, 'warn')
        except Exception as e:
            self.event('Could not start the 1 kHz link: %s' % e, 'error')
            self.cmd_disconnect()

    def feel_gates(self):
        g = []
        if not self.units.get('verified'):
            g.append('Units not verified: run the one-turn check first.')
        if self.healthy_since is None or time.perf_counter() - self.healthy_since < FEEL_HEALTHY_S:
            g.append('The link must run %d s with no lost frames or stalls.' % FEEL_HEALTHY_S)
        if self.fault:
            g.append('Drive reports a fault.')
        return g

    def cmd_feel(self, m):
        if self.stage != 'listen':
            return
        if not m.get('checklist'):
            self.event('Stage 3 needs the bench checklist ticked.', 'warn')
            return
        gates = self.feel_gates()
        if gates:
            for g in gates:
                self.event('Not yet: ' + g, 'warn')
            return
        self.ctl.stop()
        self.drive_target = 'off'
        self.bus.request_state(op=True)
        self.feel_t0 = time.perf_counter()
        self.stage = 'feel-wait'
        self.event('Stage 3: requesting OP. The power stage stays off until ENABLE.')

    def cmd_back(self):
        if self.stage not in ('feel', 'feel-wait'):
            return
        self.stop_all('')
        self.disable_ms = 50
        self.stage = 'back-wait'

    def cmd_fault_reset(self):
        if self.stage not in ('feel', 'feel-wait', 'listen'):
            self.event('Fault reset needs stage 3.', 'warn')
            return
        if dl.cia402_state(self.sw) != 'Fault':
            self.event('No fault to reset.')
            return
        self.drive_target = 'off'
        self.reset_cycles = 40
        self.event('Fault reset requested by user.')

    def cmd_measure_end(self, m):
        if not self.meas or self.counts is None:
            self.event('Press Start first.', 'warn')
            return
        turns = float(m.get('turns', 1))
        delta = self.counts - self.meas['start']
        self.meas = None
        if turns <= 0 or abs(delta) < 1000:
            self.event('The shaft hardly moved (%d counts). Try again.' % delta, 'warn')
            return
        per = abs(delta) / turns
        cands = [2 ** n for n in range(12, 25)] + [10000, 2500, 5000]
        best = min(cands, key=lambda c: abs(math.log(per / c)))
        err = per / best - 1
        if abs(err) > 0.03:
            self.event('Measured %.0f counts per turn, which is not a standard resolution (nearest %d, %+.1f %%). '
                       'Not saved. Check the turn count and try again.' % (per, best, err * 100), 'warn')
            return
        if self.ctl.state in ('waiting', 'active'):
            self.event('Stop the Controller before changing units.', 'warn')
            return
        self.units = {'counts_per_rev': best, 'verified': True, 'reversed': bool(self.units.get('reversed')),
                      'measured_per_turn': round(per, 1),
                      'turns': turns, 'direction': 'clockwise=+' if (delta > 0) else 'clockwise=-?',
                      'raw_delta': delta, 'date': datetime.datetime.now().isoformat(timespec='seconds'),
                      'source': 'fake drive' if self.fake else 'A6 drive'}
        self.save_units()
        self.rebuild_controller(best)
        self.compute_vel_limit()
        self.event('Units verified: %.0f counts measured per turn -> %d (%+.2f %%). Saved%s.'
                   % (per, best, err * 100, '' if not self.fake else ' for this fake session only'))

    def cmd_restore_settings(self):
        if self.stage != 'look' or self.fake or not self.bus:
            self.event('Put back drive settings: connect stage 1 to the real drive first.', 'warn')
            return
        for line in self.bus.restore_pending():
            self.event(line, 'info' if 'confirmed' in line else 'error')
        self.pending = self.bus.pending_changes()
        self.info = self.bus.read_info()
        self.alert = '' if not self.pending else 'Drive settings still NOT put back. Check the event log.'

    def cmd_disconnect(self):
        if self.stage in ('listen', 'feel', 'feel-wait', 'back-wait'):
            self.soft_close()
        self.close_bus()
        if self.stage != 'off':
            self.event('Disconnected.')
        self.stage = 'off'
        gc.enable()

    def safe_ramp_down(self):
        """Zero torque and power stage off, keeping frames flowing for 60 ms."""
        self.ctl.stop()
        try:
            for i in range(60):
                cw = dl.CW_SHUTDOWN if i < 50 else dl.CW_DISABLE_VOLTAGE
                self.bus.exchange(dl.pack_out(cw=cw, target_pos=self.counts or 0, max_vel=self.vel_limit))
                time.sleep(0.001)
        except Exception:
            pass

    def soft_close(self):
        """Bring the drive down in the known-good order (avoids ErC1.2): torque 0 and power stage off
        until the drive CONFIRMS it, frames kept on the 1 ms grid; then PRE-OP with SYNC0 still
        running. close_bus() then restores settings, goes to INIT and only then disarms SYNC0."""
        bus = self.bus
        if bus is None:
            return
        self.ctl.stop()
        self.drive_target = 'off'
        self.want_ctl_enable = False
        cpos = self.counts or 0
        ds, settled, phase, n = '?', 0, 'disable', 0
        t_end = time.perf_counter() + 1.5
        while time.perf_counter() < t_end:
            now = self.wait_next()
            self.next_ns += PERIOD_NS + self.toff
            if now - self.next_ns > 5 * PERIOD_NS:
                self.next_ns = now + PERIOD_NS
            n += 1
            off = ds in ('Switch on disabled', 'Not ready', 'Fault')
            cw = dl.CW_DISABLE_VOLTAGE if (off or phase != 'disable' or ds == 'Ready to switch on')                 else dl.CW_SHUTDOWN
            try:
                inp, ok, dc = bus.exchange(self.build_out(0, cpos, cw))
            except Exception:
                inp, ok, dc = None, False, 0
            self.dc_lock(0 if (self.fake or not ok) else dc)
            if ok:
                d = dl.unpack_in(inp)
                self.sw, self.counts = d['sw'], d['pos']
                ds = dl.cia402_state(d['sw'])
            if phase == 'disable':
                settled = settled + 1 if (ok and ds in ('Switch on disabled', 'Not ready', 'Fault')) else 0
                if settled >= 50:
                    phase = 'leave'
                    try:
                        bus.request_preop()
                    except Exception as e:
                        self.event('PRE-OP request failed: %s' % e, 'warn')
                        return
            elif n % 10 == 0:
                try:
                    _, code = bus.read_state()
                except Exception:
                    code = 0
                if code in (1, 2):
                    return
        if phase == 'disable':
            self.event('Disconnect: the drive did not confirm power stage off within 1.5 s (%s, statusword 0x%04X).'
                       % (ds, self.sw or 0), 'warn')
        else:
            self.event('Disconnect: drive did not reach PRE-OP within the time allowed.', 'warn')

    def close_bus(self):
        if self.bus:
            try:
                self.bus.close()
                if getattr(self.bus, 'restored', None):
                    if getattr(self.bus, 'restore_failed', False):
                        self.alert = ('DRIVE SETTINGS NOT PUT BACK: ' + ', '.join(self.bus.restored) +
                                      '. Connect stage 1 again and press "Put back drive settings".')
                        self.event(self.alert, 'error')
                    else:
                        self.alert = ''
                        self.event('Drive settings put back: ' + ', '.join(self.bus.restored))
            except Exception as e:
                self.event('Close: %s' % e, 'warn')
        self.bus = None
        self.fake = False
        self.info = {}
        self.speed_loop = None
        self.ctl.set_speed_loop(None)
        self.torque_filter_hz = None
        self.counts = None
        self.units = load_units()
        if self.ctl.C.COUNTS_PER_REV != self.units['counts_per_rev']:
            self.rebuild_controller(self.units['counts_per_rev'])

    def drain_commands(self, limit=8):
        for _ in range(limit):
            try:
                m = self.q.get_nowait()
            except queue.Empty:
                return
            except Exception:
                return
            try:
                self.handle(m)
            except Exception as e:
                self.event('Command %s failed: %s' % (m.get('cmd'), e), 'error')

    # -- stage 1 ----------------------------------------------------------------------------------------
    def look_step(self):
        self.step_hand()
        try:
            pos, sw, fault = self.bus.read_position()
        except Exception as e:
            self.event('Read failed: %s' % e, 'error')
            self.cmd_disconnect()
            return
        if pos is not None:
            self.counts = pos
            th = self.sgn() * pos * hk.TAU / self.units['counts_per_rev']
            self.ctl.theta = th
            self.ctl.w = 0.0
            if self.ctl.prevTheta is None:
                self.ctl.zero = th
                self.ctl.prevTheta = th
        self.sw, self.fault = sw, fault

    # -- stages 2 and 3: the 1 kHz cycle ---------------------------------------------------------------
    def wait_next(self):
        target = self.next_ns
        while True:
            now = time.perf_counter_ns()
            left = target - now
            if left <= 0:
                return now
            if left > 1_200_000:
                time.sleep((left - 1_000_000) / 1e9)
            elif left > 300_000:
                time.sleep(0)

    def dc_lock(self, dc_time):
        """SOEM-style phase lock: keep our frames PHASE_TARGET_NS after each SYNC0."""
        if not dc_time:
            self.toff = 0
            return
        delta = (dc_time - PHASE_TARGET_NS) % PERIOD_NS
        if delta > PERIOD_NS // 2:
            delta -= PERIOD_NS
        self.phase_ns = delta
        self.integral += 1 if delta > 0 else (-1 if delta < 0 else 0)
        self.toff = int(-(delta / 100) - (self.integral / 20))

    def cycle(self):
        now = self.wait_next()
        gap = None if self.last_cycle_ns is None else now - self.last_cycle_ns
        self.last_cycle_ns = now
        self.next_ns += PERIOD_NS + self.toff
        if now - self.next_ns > 5 * PERIOD_NS:
            self.next_ns = now + PERIOD_NS
        if gap is not None:
            self.gaps.append(gap // 1000)

        self.drain_commands(4)
        if self.bus is None or self.stage not in ('listen', 'feel', 'feel-wait', 'back-wait'):
            return
        self.step_hand()

        try:
            inp, ok, dc = self.bus.exchange(self.out)
        except Exception as e:
            self.event('EtherCAT exchange error: %s' % e, 'error')
            ok, inp, dc = False, None, 0
        if self.fake:
            dc = 0              # the fake drive has no DC clock to lock to
        self.dc_lock(dc if ok else 0)

        ctl = self.ctl
        stage = self.stage
        if not ok:
            self.bad_wkc += 1
            self.lost_total += 1
            self.healthy_since = None
            if self.bad_wkc >= 3 and (ctl.state in ('waiting', 'active') or self.drive_target == 'on'):
                self.stop_all('EtherCAT frames lost (%d in a row)' % self.bad_wkc)
            if self.bad_wkc in (1, 1000, 10000):
                self.event('EtherCAT frames lost: %d in a row so far (stage %s)' % (self.bad_wkc, stage),
                           'warn' if self.bad_wkc == 1 else 'error')
            self.rec_row(False, 0, gap)
            # v0.3.2: resend the last frame unchanged. Until 19 Nov this sent idle_cw() = controlword 6
            # ("shutdown"), so ONE lost frame switched the drive to Ready to switch on: every "drive switched
            # off by itself" since 18 Nov was this app, not the drive. Three in a row still stops (above).
            self.rec_tick()
            return
        missed = self.bad_wkc
        self.bad_wkc = 0

        d = dl.unpack_in(inp)
        step = 0 if self.counts is None else d['pos'] - self.counts
        jump = abs(step) > self.units['counts_per_rev'] * 0.1
        self.counts, self.sw, self.tq = d['pos'], d['sw'], d['tq']
        ds = dl.cia402_state(self.sw)

        # PC stalls
        if gap is not None and gap > 2.5 * PERIOD_NS:
            self.overruns += 1
            self.healthy_since = None
            if ctl.prevTheta is not None:      # don't read the stall as a burst of speed
                ctl.prevTheta = self.sgn() * d['pos'] * hk.TAU / ctl.C.COUNTS_PER_REV
            if gap > 20 * PERIOD_NS:
                self.stalls += 1
                if ctl.state in ('waiting', 'active') or self.drive_target == 'on':
                    self.stop_all('PC loop stalled for %d ms' % (gap // 1_000_000))
        elif self.healthy_since is None:
            self.healthy_since = time.perf_counter()

        if jump:
            self.stop_all('Encoder jump of %d counts in one cycle' % step)
        # After lost frames this position is (missed+1) cycles newer than the last one the Controller
        # saw. Spread the step so the speed reading doesn't jump (18 Nov: one lost frame gave a kick).
        if missed and ctl.prevTheta is not None and not jump:
            th_now = self.sgn() * d['pos'] * hk.TAU / ctl.C.COUNTS_PER_REV
            ctl.prevTheta = th_now - (th_now - ctl.prevTheta) / (missed + 1)

        # Faults
        if d['fault'] or ds == 'Fault':
            if not self.fault:
                self.fault = d['fault'] or 1
                panel = None
                raw = self.bus.sdo_read(0x203F, 0)
                if raw:
                    panel = struct.unpack('<I', raw[:4].ljust(4, b'\x00'))[0]
                self.fault_text = dl.describe_fault(d['fault'], panel)
                self.stop_all('Drive fault: ' + self.fault_text)
                if self.fault_text.startswith('Er06.0'):
                    self.event('Er06.0 = runaway protection tripped. For the C06.20 test this means the app DOES need '
                               'C06.20 off. Power cycle the drive to clear it, and note which mode and what you did.',
                               'error')
        else:
            if self.fault:
                self.event('Drive fault cleared.')
            self.fault, self.fault_text = 0, ''

        # Screen heartbeat
        if (ctl.state in ('waiting', 'active') or self.drive_target == 'on') and \
                time.perf_counter() - self.hb.value > HB_TIMEOUT_S:
            self.stop_all('Lost contact with the screen')

        # AL state check every 50 ms
        if now - self.al_check_ns > 50_000_000:
            self.al_check_ns = now
            try:
                self.al_state, self.al_code = self.bus.read_state()
            except Exception:
                self.al_state, self.al_code = '?', 0
            if stage == 'feel-wait':
                if self.al_code == 8:
                    self.stage = stage = 'feel'
                    self.event('Stage 3 (feel): drive in OP, power stage off. Press ENABLE when ready.')
                elif time.perf_counter() - self.feel_t0 > 3:
                    self.bus.request_state(op=False)
                    self.stage = stage = 'listen'
                    self.event('Drive did not reach OP within 3 s (state %s). Back to stage 2.' % self.al_state, 'error')
            elif stage == 'feel' and self.al_code != 8:
                self.stop_all('Drive left OP (%s)' % self.al_state)
                self.stage = stage = 'listen'
            elif stage == 'back-wait' and self.disable_ms <= 0:
                self.bus.request_state(op=False)
                self.stage = stage = 'listen'
                self.healthy_since = time.perf_counter()
                self.event('Back to stage 2 (listen).')
        if stage == 'back-wait':
            self.disable_ms -= 1

        # Drive left Operation enabled by itself
        if self.prev_ds == 'Operation enabled' and ds != 'Operation enabled' and self.drive_target == 'on':
            extra = ''
            try:
                e1 = dl.decode_value(self.bus.sdo_read(0x603F, 0), '<H')
                e2 = dl.decode_value(self.bus.sdo_read(0x203F, 0), '<I')
                e3 = dl.decode_value(self.bus.sdo_read(0x6041, 0), '<H')
                extra = ', 603Fh=%s, 203Fh=%s, 6041h by SDO=%s' % (
                    hex(e1) if e1 is not None else '?', hex(e2) if e2 is not None else '?',
                    ('0x%04X %s' % (e3, dl.cia402_state(e3))) if e3 is not None else '?')
            except Exception:
                pass
            self.stop_all('Drive switched off by itself (%s, statusword 0x%04X, AL %s%s)'
                          % (ds, self.sw, self.al_state, extra))
        self.prev_ds = ds

        # Controller (runs in stage 2 as a shadow, drives the motor in stage 3)
        st0, note0, nu0 = ctl.state, ctl.notice, ctl.noticeUntil
        units = ctl.tick(self.sgn() * d['pos'])          # the Controller works in the app's frame
        if st0 in ('waiting', 'active') and ctl.state not in ('waiting', 'active') and ctl.stopReason:
            self.event('STOP (app): ' + ctl.stopReason, 'warn')
            self.blackbox(ctl.stopReason)
        elif ctl.notice and (ctl.notice != note0 or ctl.noticeUntil != nu0):
            # v0.3.1: every alert is logged (a repeat too), and a torque cut saves the last 3 s to look at
            self.event(ctl.notice, 'warn')
            if 'oscillation' in ctl.notice or 'Crashed' in ctl.notice:
                self.blackbox(ctl.notice)
        # v0.3.5: Safe Dial progress in the event log, so a bench failure shows which step went wrong
        if ctl.mode == 'safe':
            s = ctl.st
            key = (s.safeStage, bool(s.safeOpen), s.safeVis)
            prev = getattr(self, 'safe_prev', None)
            if prev is not None and key != prev:
                dial = int(round(((ctl.theta - ctl.zero) / (2 * math.pi / 100)))) % 100
                if key[1] and not prev[1]:
                    self.event('Safe: OPEN (dial now %02d)' % dial)
                elif not key[1] and prev[1]:
                    self.event('Safe: locked')
                elif key[0] == 1 and prev[0] == 0:
                    self.event('Safe: 1st number OK (dial now %02d)' % dial)
                elif key[0] == 2 and prev[0] == 1:
                    self.event('Safe: 2nd number OK (dial now %02d, pass %d)' % (dial, s.safeVis))
                elif key[0] == 1 and key[2] != prev[2] and key[2] > 0:
                    self.event('Safe: passed the 2nd number (%d)' % key[2])
                elif key[0] == 0 and prev[0] > 0:
                    self.event('Safe: scrambled, start again (dial now %02d)' % dial, 'warn')
            self.safe_prev = key
        else:
            self.safe_prev = None
        if ctl.state in ('stopped', 'disabled') and self.drive_target == 'on' and not self.want_ctl_enable:
            self.drive_target = 'off'

        # Enable sequence
        cw = self.idle_cw()
        if self.reset_cycles > 0:
            self.reset_cycles -= 1
            cw = dl.CW_FAULT_RESET if self.reset_cycles > 20 else dl.CW_DISABLE_VOLTAGE
        elif stage == 'feel' and self.drive_target == 'on':
            if ds == 'Switch on disabled':
                cw = dl.CW_SHUTDOWN
            elif ds == 'Ready to switch on':
                cw = dl.CW_SWITCH_ON
            elif ds == 'Switched on':
                self.sync_count += 1
                cw = dl.CW_SWITCH_ON if self.sync_count < 20 else dl.CW_ENABLE_OP
            elif ds == 'Operation enabled':
                cw = dl.CW_ENABLE_OP
                if self.want_ctl_enable:
                    self.want_ctl_enable = False
                    ctl.enable()
                    self.event('Drive enabled. Turn the knob by hand to start.')
            if self.want_ctl_enable and time.perf_counter() - self.enable_t0 > 1.5:
                self.stop_all('Drive did not enable within 1.5 s (state: %s)' % ds)
                cw = dl.CW_SHUTDOWN

        # Torque above cap (drive-reported)
        if stage == 'feel' and ds == 'Operation enabled' and abs(self.tq) > ctl.cap_units() + 30:
            self.over_cap_cycles += 1
            if self.over_cap_cycles > 20:
                self.stop_all('Drive torque %.1f %% is above the cap' % (self.tq / 10))
        else:
            self.over_cap_cycles = 0

        live = (stage == 'feel' and ds == 'Operation enabled' and self.drive_target == 'on'
                and ctl.state == 'active')
        send = units if live else 0
        csv = live and ctl.csv
        # v0.2.15 speed mode guard: in Drag and Non-Newtonian the drive must only ever resist. If it pushes
        # the knob along its motion for 50 ms (wrong speed scaling, or the drive's loop misbehaving): stop.
        # It also stops if the drive's resistance is clearly not what the app asked for: missing while the
        # knob moves (A) or far too much (B). Both are the signature of a speed-loop integral, which C01.02 =
        # 512 ms should switch off (A6 manual); the simulator (tools/speed_study.py) checked these rules
        # give no false trips for a drive gain 0.5x to 2x the assumed one.
        tq_app = self.sgn() * self.tq / 10
        why = None
        if csv and ctl.mode in ('drag', 'nonnewt') and abs(hk.to_rpm(ctl.w)) > 5:
            sw_ = hk.sign(ctl.w)
            res = -tq_app * sw_                                   # measured resistance, %
            exp = -ctl.effT / ctl.C.RATED_NM * 100 * sw_          # resistance asked for, %
            slowing = -ctl.acc * sw_ > 50                         # torque readings lag while it slows
            if res < -3 and abs(hk.to_rpm(ctl.w)) > 10:
                why = 'pushed the knob along with its motion'
            elif not slowing and exp > 3 and res < 0.25 * exp:
                why = 'did not resist as asked'
            elif res > 2.5 * max(exp, 0) + 5:
                why = 'resisted far more than asked'
        if why:
            self.csv_push += 1
            if self.csv_push > 50:
                self.stop_all('Speed mode: the drive %s (%.1f %% at %.0f rpm). Drag should only resist, by the '
                              'amount set. A speed-loop integral may still be active.' % (why, tq_app, hk.to_rpm(ctl.w)))
                csv = False
        else:
            self.csv_push = max(0, self.csv_push - 1)
        if csv:
            vt_units = int(round(self.sgn() * ctl.vt * self.units['counts_per_rev'] / hk.TAU))
            self.out = self.build_out(0, d['pos'], cw, vt_units=vt_units)
        else:
            self.out = self.build_out(self.sgn() * send, d['pos'], cw)   # back to the drive's frame
        self.rec_row(True, send, gap)
        self.rec_tick()

    def rec_tick(self):
        if self.rec_until is not None and time.perf_counter() >= self.rec_until:
            self.rec_until = None
            name = self.rec_save(self.rec_meta['seconds'], self.rec_meta['label'])
            self.rec_last = name
            self.event('Recording saved: recordings\\%s' % name)

    def idle_cw(self):
        return dl.CW_SHUTDOWN if self.stage in ('feel', 'back-wait') else dl.CW_DISABLE_VOLTAGE

    def build_out(self, torque_units, pos, cw, vt_units=None):
        cu = self.ctl.cap_units()
        if vt_units is not None:     # v0.2.15 speed mode: target speed, torque limited to the cap as always
            return dl.pack_out(cw=cw, target_pos=pos, target_vel=vt_units, torque=0, mode=dl.MODE_CSV,
                               max_vel=self.vel_limit, tlim_pos=cu, tlim_neg=cu)
        return dl.pack_out(cw=cw, target_pos=pos, target_vel=0, torque=hk.clamp(torque_units, -cu, cu),
                           mode=dl.MODE_CST, max_vel=self.vel_limit, tlim_pos=cu, tlim_neg=cu)

    # -- telemetry -----------------------------------------------------------------------------------
    def publish(self):
        ctl = self.ctl
        snap = ctl.snapshot()
        g = list(self.gaps)
        gaps = {'max_us': max(g) if g else 0, 'mean_us': (sum(g) / len(g)) if g else 0,
                'over1_5ms': sum(1 for x in g if x > 1500), 'n': len(g)}
        hand = None
        if self.fake and self.bus:
            hand = {'held': self.bus.motor.hand['held'], 'target': self.hand_k() * self.bus.motor.hand['target']}
        snap.update({
            'stage': self.stage, 'source': ('fake' if self.fake else 'drive') if self.bus else 'none',
            'tripRpm': ctl.tripRpm, 'selfRpm': ctl.selfRpm, 'counts': self.counts,
            'units': self.units, 'info': self.info, 'events': list(self.events),
            'drive': {'sw': self.sw, 'state': dl.cia402_state(self.sw) if self.bus else '', 'fault': self.fault,
                      'faultText': self.fault_text, 'torquePct': self.sgn() * self.tq / 10, 'target': self.drive_target,
                      'al': self.al_state},
            'link': {'lost': self.lost_total, 'overruns': self.overruns, 'stalls': self.stalls,
                     'healthyS': (time.perf_counter() - self.healthy_since) if self.healthy_since else 0,
                     'phaseUs': self.phase_ns / 1000, 'gaps': gaps, 'rt': self.rt_ok,
                     'velLimit': self.vel_limit},
            'gates': self.feel_gates() if self.stage == 'listen' else [],
            'measuring': self.meas is not None, 'hand': hand,
            'alert': self.alert, 'pending': self.pending,
            'recording': max(0.0, self.rec_until - time.perf_counter()) if self.rec_until else 0.0,
            'recLast': self.rec_last,
            'fakeMotor': self.bus.motor.theta if (self.fake and self.bus) else None,
            'speedLoop': self.speed_loop, 'csv': bool(ctl.csv), 'capUnits': ctl.cap_units(), 'capUnlocked': ctl.capUnlocked,
            'torqueFilterHz': self.torque_filter_hz, 'speedTargetRpm': hk.to_rpm(ctl.vt),
            'speedDamping': ctl.spdD,
        })
        self.tel.write(json.dumps(snap).encode())

    # -- main loop --------------------------------------------------------------------------------------
    def parent_alive(self):
        import multiprocessing
        par = multiprocessing.parent_process()
        return par is None or par.is_alive()

    def run(self):
        last_parent_check = 0.0
        try:
            while not self.quit:
                t0 = time.perf_counter()
                if t0 - last_parent_check > 0.2:
                    last_parent_check = t0
                    if not self.parent_alive():
                        self.stop_all('The server window was closed')
                        break
                if self.stage in ('listen', 'feel', 'feel-wait', 'back-wait'):
                    self.cycle()
                    t = time.perf_counter()
                    if t - self.last_pub > 1 / 60:
                        self.last_pub = t
                        self.publish()
                else:
                    self.drain_commands(16)
                    if self.stage == 'look':
                        self.look_step()
                    self.publish()
                    time.sleep(0.05 if self.stage == 'look' else 0.03)
        except Exception:
            self.event('Worker crashed: ' + traceback.format_exc().splitlines()[-1], 'error')
            self.logf.write(traceback.format_exc())
        finally:
            if self.quit_reason:
                self.stop_all(self.quit_reason)
            try:
                self.cmd_disconnect()
            except Exception:
                pass
            self.closed_evt.set()
            try:
                self.publish()
            except Exception:
                pass
            self.logf.close()
            self.tel.close()


def main(cmd_q, shm_name, hb, opts):
    Worker(cmd_q, shm_name, hb, opts).run()
