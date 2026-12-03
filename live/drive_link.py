"""
Haptic Knob Lab - link to the A6-EC drive.

Two interchangeable buses with the same methods:
  EcatBus  the real drive over EtherCAT (pysoem + Npcap), one slave only.
  FakeBus  a software drive that behaves like the A6 at the byte level (CiA402 state machine,
           PDO layout, torque limits, motor physics). Used to test everything without hardware.

PDO maps (fixed maps in the A6-EC manual, section 9 "PDO mapping"):
  RPDO 1704h, 23 bytes: 6040 u16, 607A i32, 60FF i32, 6071 i16, 6060 i8, 60B8 u16, 607F u32,
                        60E0 u16, 60E1 u16
  TPDO 1B02h, 25 bytes: 603F u16, 6041 u16, 6064 i32, 6077 i16, 6061 i8, 60B9 u16, 60BA i32,
                        60BC i32, 60FD u32
Nothing here ever writes to the drive's non-volatile memory (object 1010h is never touched).
"""
import json
import math
import os
import struct
import time

import hk_engine as hk

TAU_ = 2 * math.pi

RX_FMT = '<HiihbHIHH'      # what we send   (1704h)
TX_FMT = '<HHihbHiiI'      # what we receive (1B02h)
RX_LEN = struct.calcsize(RX_FMT)
TX_LEN = struct.calcsize(TX_FMT)
assert RX_LEN == 23 and TX_LEN == 25

RPDO_MAP = 0x1704
TPDO_MAP = 0x1B02

# CiA402 controlwords
CW_DISABLE_VOLTAGE = 0x0000
CW_SHUTDOWN = 0x0006          # -> Ready to switch on (power stage off)
CW_SWITCH_ON = 0x0007
CW_ENABLE_OP = 0x000F
CW_FAULT_RESET = 0x0080
MODE_CST = 10
MODE_CSV = 9                  # v0.2.15 speed mode: the drive's own speed loop (60FF target velocity)

# Speed mode (v0.2.15). C01.01 speed loop gain (0.1 Hz) and C01.02 integral time (0.01 ms) are the only
# drive settings it changes; both go in the ledger and are put back on Disconnect.
SPEED_GAIN = (0x2001, 0x02)
SPEED_TI = (0x2001, 0x03)
SPEED_TI_MAX = 51200          # 512 ms, the weakest integral the drive allows
J_DRIVE_MOTOR = 1.77e-4       # kg.m2, A6M80-750 rotor: what the drive's gain in Hz is scaled by (assumed)


def speed_kv(gain_hz, inertia_ratio):
    """Damping (N.m per rad/s) the drive's speed loop gives for a gain in Hz, as the A6 manual defines
    it: gain = bandwidth when C00.06 matches the load. ASSUMED scaling, to calibrate on the bench."""
    return 2 * math.pi * gain_hz * J_DRIVE_MOTOR * (1 + inertia_ratio)


def cia402_state(sw):
    if sw & 0x4F == 0x00: return 'Not ready'
    if sw & 0x4F == 0x40: return 'Switch on disabled'
    if sw & 0x6F == 0x21: return 'Ready to switch on'
    if sw & 0x6F == 0x23: return 'Switched on'
    if sw & 0x6F == 0x27: return 'Operation enabled'
    if sw & 0x6F == 0x07: return 'Quick stop active'
    if sw & 0x4F == 0x0F: return 'Fault reaction'
    if sw & 0x4F == 0x08: return 'Fault'
    return 'Unknown'


def pack_out(cw=0, target_pos=0, target_vel=0, torque=0, mode=MODE_CST, probe=0, max_vel=0,
             tlim_pos=0, tlim_neg=0):
    return struct.pack(RX_FMT, cw & 0xFFFF, int(target_pos), int(target_vel), int(torque), int(mode),
                       probe, int(max_vel), int(tlim_pos), int(tlim_neg))


def unpack_in(b):
    v = struct.unpack(TX_FMT, bytes(b[:TX_LEN]))
    return {'fault': v[0], 'sw': v[1], 'pos': v[2], 'tq': v[3], 'mode': v[4], 'di': v[8]}


_here = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(_here, 'a6_faults.json'), encoding='utf-8') as _f:
    _FAULTS = json.load(_f)
FAULT_BY_PANEL = {int(k, 16): v for k, v in _FAULTS['byPanel'].items()}
FAULT_BY_BUS = {int(k, 16): v for k, v in _FAULTS['byBus'].items()}


def describe_fault(bus_code, panel_code=None):
    if panel_code:
        f = FAULT_BY_PANEL.get(panel_code & 0xFFFF)
        if f:
            return '%s %s%s' % (f['er'], f['name'], '' if f['resettable'] else ' (needs power cycle)')
    names = FAULT_BY_BUS.get(bus_code)
    if names:
        return 'code 0x%04X (%s)' % (bus_code, ' / '.join(names[:4]))
    return 'code 0x%04X' % bus_code


# Read-only objects shown in stage 1 ("Look"). (index, sub, struct format, label)
INFO_OBJECTS = [
    (0x1008, 0, 'str', 'Device name'),
    (0x100A, 0, 'str', 'Software version'),
    (0x2042, 0x11, '<H', 'U42.10 drive model code'),   # v0.3.7: the A6 reports models as numbers only (manual 2042h/U42)
    (0x2042, 0x12, '<H', 'U42.11 motor model code'),
    (0x6041, 0, '<H', 'Statusword'),
    (0x603F, 0, '<H', 'Fault code (603F)'),
    (0x203F, 0, '<I', 'Panel fault code (203F)'),
    (0x6061, 0, '<b', 'Mode in use (6061)'),
    (0x6064, 0, '<i', 'Position (6064)'),
    (0x6072, 0, '<H', 'Max torque 6072 (0.1 % rated)'),
    (0x607F, 0, '<I', 'Max speed 607F'),
    (0x60E0, 0, '<H', 'Torque limit + 60E0'),
    (0x60E1, 0, '<H', 'Torque limit - 60E1'),
    (0x607E, 0, '<B', 'Polarity 607E'),
    (0x2000, 0x02, '<H', 'C00.01 forward direction'),    # v0.4.0: direction check fingerprint (factory 0)
    (0x6091, 1, '<I', 'Gear ratio 6091:1 (motor)'),
    (0x6091, 2, '<I', 'Gear ratio 6091:2 (shaft)'),
    (0x2006, 0x21, '<H', 'C06.20 runaway protection'),
    (0x2013, 0x06, '<H', 'C13.05 sync mode'),
    (0x2001, 0x0C, '<H', 'C01.0B 2nd torque filter (Hz)'),
    (0x1C32, 1, '<H', 'Sync type 1C32:1'),
    (0x2000, 0x07, '<H', 'C00.06 load inertia ratio (%)'),
    (0x2001, 0x02, '<H', 'C01.01 speed loop gain (0.1 Hz)'),
    (0x2001, 0x03, '<H', 'C01.02 speed loop integral (0.01 ms)'),
    (0x2001, 0x04, '<H', 'C01.03 torque filter (Hz)'),      # v0.3.6: the A6-EC manual's unit is Hz (default 200)
]


def decode_value(raw, fmt):
    if raw is None:
        return None
    if fmt == 'str':
        return raw.split(b'\x00')[0].decode('latin-1', 'replace').strip()
    n = struct.calcsize(fmt)
    if len(raw) < n:
        raw = raw + b'\x00' * (n - len(raw))
    return struct.unpack(fmt, raw[:n])[0]


def list_adapters():
    try:
        import pysoem
        return [{'name': a.name, 'desc': a.desc.decode('latin-1') if isinstance(a.desc, bytes) else str(a.desc)}
                for a in pysoem.find_adapters()]
    except Exception as e:      # pragma: no cover
        return [{'name': '', 'desc': 'pysoem unavailable: %s' % e}]


# =============================================================================================
# ---------------------------------------------------------------------------------------------
# Drive-settings ledger.  MEASURED 18 Nov 2026: this A6/AS715N STORES SDO-written values across a
# power cycle, so any change the app makes is a real drive-setting change.  Before changing a
# setting we record its ORIGINAL value here; the entry is removed only after a verified restore.
# If a session dies (link loss, window killed, power cut) the next session knows the true original
# and never mistakes an already-changed value for it.
LEDGER_FILE = os.path.join(_here, 'drive_changes.json')


def load_ledger(path=None):
    path = path or LEDGER_FILE
    try:
        with open(path, encoding='utf-8') as f:
            d = json.load(f)
        return d if isinstance(d, dict) else {}
    except Exception:
        return {}


def _retry_file_op(fn, tries=60, wait=0.05):
    """3 Dec 2026: Dropbox (or antivirus) briefly holds a just-written file open while it syncs it, so
    Windows refuses a replace/delete with WinError 5 or 32. That stopped a two-drive start on 3 Dec
    ("Could not start the 1 kHz link: Access is denied ... drive_changes.json"). Retry for up to ~3 s."""
    for n in range(tries):
        try:
            return fn()
        except FileNotFoundError:
            raise
        except PermissionError:
            if n == tries - 1:
                raise
            time.sleep(wait)


def save_ledger(d, path=None):
    path = path or LEDGER_FILE
    if not d:
        try:
            _retry_file_op(lambda: os.remove(path))
        except FileNotFoundError:
            pass
        return
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(d, f, indent=1)
    _retry_file_op(lambda: os.replace(tmp, path))


def ledger_key(index, sub, k=0):
    """Drive 1 keeps the original key format; v0.4.0 two-knob sessions prefix drive 2's keys with '2/'."""
    base = '%04X:%02X' % (index, sub)
    return base if k == 0 else '%d/%s' % (k + 1, base)


def parse_ledger_key(key):
    """-> (k, index, sub, base key)"""
    k = 0
    if '/' in key:
        pre, key = key.split('/', 1)
        k = int(pre) - 1
    i, sub = (int(x, 16) for x in key.split(':'))
    return k, i, sub, key


def change_name(key):
    k, _, _, base = parse_ledger_key(key)
    return ('Drive %d ' % (k + 1) if k else '') + CHANGE_NAMES.get(base, base)


CHANGE_NAMES = {'2006:21': 'C06.20 runaway protection', '2001:02': 'C01.01 speed loop gain',
                '2001:03': 'C01.02 speed loop integral time', '2001:04': 'C01.03 torque filter (Hz)'}
# v0.3.6 torque-filter test (psionic001 21 Nov): C01.03 for this session only, put back on Disconnect (range 5-16000 Hz)
TORQUE_FILTER = (0x2001, 0x04)
TORQUE_FILTER_CHOICES = (200, 400)


class EcatBus:
    """The real drive. Refuses to run unless exactly one EtherCAT slave is found
    (v0.4.0: or exactly two, for the Two knob demo, when n_drives=2)."""
    kind = 'A6 drive'

    def __init__(self, ifname, cycle_ns=1_000_000, n_drives=1):
        if n_drives not in (0, 1, 2):          # 0 (3 Dec): one or two, whichever is on the cable
            raise ValueError('n_drives must be 0, 1 or 2')
        self.ifname = ifname
        self.cycle_ns = cycle_ns
        self.n_drives = n_drives
        self.m = None
        self.s = None
        self.ss = []
        self.mapped = False
        self.saved = {}          # original values of anything we change, restored on close
        self.ledger_path = LEDGER_FILE
        self.restored = []
        self.restore_failed = False
        self.runaway_note = ''

    def open(self):
        import pysoem
        self.pysoem = pysoem
        m = pysoem.Master()
        m.open(self.ifname)
        self.m = m
        n = m.config_init()
        if n <= 0:
            raise RuntimeError('No EtherCAT drive found on this adapter. Check the cable and drive power.')
        if self.n_drives == 0:
            if n not in (1, 2):
                raise RuntimeError('Found %d EtherCAT devices. This app only runs with ONE drive (one knob) or TWO '
                                   'drives (two knobs) on the cable, so it can never command the rig.' % n)
            self.n_drives = n
        if self.n_drives == 1 and n != 1:
            raise RuntimeError('Found %d EtherCAT devices. This app only runs with exactly ONE drive on the '
                               'cable (the bench motor), so it can never command the rig.' % n)
        if self.n_drives == 2 and n != 2:
            raise RuntimeError('Found %d EtherCAT device%s. The Two knob demo only runs with exactly TWO drives on '
                               'the cable (the two bench knobs), so it can never command the rig.'
                               % (n, '' if n == 1 else 's'))
        self.ss = [m.slaves[i] for i in range(n)]
        self.s = self.ss[0]
        names = [x.name for x in self.ss]
        return {'slaves': n, 'name': ' + '.join(names), 'man': self.s.man, 'id': self.s.id}

    # -- stage 1: mailbox (SDO) reads only --------------------------------------------------
    def sdo_read(self, index, sub, k=0):
        try:
            return bytes(self.ss[k].sdo_read(index, sub))
        except Exception:
            return None

    def read_info(self, k=0):
        return {label: decode_value(self.sdo_read(i, s, k), f) for i, s, f, label in INFO_OBJECTS}

    def read_position(self, k=0):
        raw = self.sdo_read(0x6064, 0, k)
        sw = self.sdo_read(0x6041, 0, k)
        fault = self.sdo_read(0x603F, 0, k)
        return (decode_value(raw, '<i'), decode_value(sw, '<H') or 0, decode_value(fault, '<H') or 0)

    # -- stage 2: cyclic process data ---------------------------------------------------------
    def start_cyclic(self, hard_cap_units, leave_runaway=False, speed_loop=None, torque_filter_hz=None):
        pysoem, m = self.pysoem, self.m
        if self.n_drives == 2 and speed_loop:
            raise RuntimeError('Speed mode is not available in the Two knob demo.')
        # 6072h is NOT written any more (18 Nov 2026): writes are permanent on this drive. The torque
        # limit is sent every cycle instead (60E0h/60E1h in the RPDO = the app's cap).
        # Runaway protection C06.20 (2006h:21h) off while the app runs (option A, chosen 18 Nov 2026):
        # a hand turning the knob against the motor trips Er06.0 otherwise.  Restored in close().
        self.runaway_note = ''
        if leave_runaway:
            # C06.20 test (psionic001, 18 Nov): change NOTHING in the drive. If Er06.0 never trips with a hand
            # fighting the motor, the app need not touch drive settings at all.
            cur = decode_value(self.sdo_read(0x2006, 0x21), '<H')
            self.runaway_note = ('C06.20 runaway protection left as it is (%s): nothing in the drive is changed. '
                                 'If Er06.0 trips, that answers the test; power cycle the drive to clear it.' % cur)
        else:
            pair_notes = []
            for k in range(self.n_drives):          # v0.4.0: every drive on the cable (1 or 2)
                self.runaway_note = ''
                self.set_for_session(0x2006, 0x21, 0, '<H', k)
                if self.runaway_note:
                    pair_notes.append(self.runaway_note)
            self.runaway_note = ' '.join(pair_notes)
        notes = [self.runaway_note] if self.runaway_note else []
        if speed_loop:
            # v0.2.15 speed mode: written now, before SAFE-OP, with the power stage off. Never while running.
            self.runaway_note = ''
            self.set_for_session(*SPEED_GAIN, int(speed_loop['gain_units']), '<H')
            if self.runaway_note: notes.append(self.runaway_note)
            self.runaway_note = ''
            self.set_for_session(*SPEED_TI, SPEED_TI_MAX, '<H')
            if self.runaway_note: notes.append(self.runaway_note)
        if torque_filter_hz:
            # v0.3.6: written now, before SAFE-OP, with the power stage off. Recorded in the ledger first.
            # 3 Dec: on every drive on the cable (the Two knob demo has two)
            for k in range(self.n_drives):
                self.runaway_note = ''
                self.set_for_session(*TORQUE_FILTER, int(torque_filter_hz), '<H', k)
                if self.runaway_note: notes.append(self.runaway_note)
        self.runaway_note = ' '.join(notes)

        cycle = self.cycle_ns

        def make_cfg(s):
            def cfg(*_):
                s.sdo_write(0x1C12, 0, b'\x00')
                s.sdo_write(0x1C13, 0, b'\x00')
                s.sdo_write(0x1C12, 1, struct.pack('<H', RPDO_MAP))
                s.sdo_write(0x1C12, 0, b'\x01')
                s.sdo_write(0x1C13, 1, struct.pack('<H', TPDO_MAP))
                s.sdo_write(0x1C13, 0, b'\x01')
                s.dc_sync(True, cycle, 0)
            return cfg

        for s in self.ss:
            s.config_func = make_cfg(s)
        m.config_dc()
        m.config_map()
        for k, s in enumerate(self.ss):
            if len(s.output) != RX_LEN or len(s.input) != TX_LEN:
                raise RuntimeError('Drive %d: unexpected PDO sizes: out %d (want %d), in %d (want %d)'
                                   % (k + 1, len(s.output), RX_LEN, len(s.input), TX_LEN))
        self.mapped = True
        if m.state_check(pysoem.SAFEOP_STATE, 200_000) != pysoem.SAFEOP_STATE:
            m.read_state()
            raise RuntimeError('Drive did not reach SAFE-OP (AL status %s)'
                               % ', '.join('0x%04X' % s.al_status for s in self.ss))
        self.expected_wkc = m.expected_wkc

    def set_for_session(self, index, sub, value, fmt, k=0):
        """Change one drive setting while the app runs, recording the true original in the ledger first."""
        key = ledger_key(index, sub, k)
        name = change_name(key)
        led = load_ledger(self.ledger_path)
        cur_raw = self.sdo_read(index, sub, k)
        if cur_raw is None:
            raise RuntimeError('Could not read %s before changing it' % name)
        cur = decode_value(cur_raw, fmt)
        if key in led:
            orig = int(led[key]['original'])
            note = ' (an earlier session left it at %d; your setting %d will be put back)' % (cur, orig)
        else:
            orig = cur
            note = ''
        if orig == value:          # the drive's own setting already matches: nothing to change or restore
            return
        if key not in led:
            led[key] = {'original': orig, 'set': value, 'fmt': fmt,
                        'date': time.strftime('%Y-%m-%dT%H:%M:%S')}
            save_ledger(led, self.ledger_path)
        self.saved[(k, index, sub)] = struct.pack(fmt, orig)
        if cur != value:
            self.ss[k].sdo_write(index, sub, struct.pack(fmt, value))
            back = decode_value(self.sdo_read(index, sub, k), fmt)
            if back != value:
                raise RuntimeError('Drive did not accept %s = %d (read back %s)' % (name, value, back))
        self.runaway_note = ('%s set to %d while the app runs (your setting is %d; put back on Disconnect)%s.'
                             % (name, value, orig, note))

    def pending_changes(self):
        """Ledger entries = settings an earlier session changed and did not put back."""
        out = []
        for key, e in load_ledger(self.ledger_path).items():
            k, i, sub, _ = parse_ledger_key(key)
            now = decode_value(self.sdo_read(i, sub, k), e.get('fmt', '<H')) if k < len(self.ss) else None
            out.append({'key': key, 'name': change_name(key), 'original': e['original'],
                        'now': now if k < len(self.ss) else 'not on the cable now'})
        return out

    def restore_pending(self):
        """Put back every ledger entry (stage 1 'Put back drive settings' button). Returns text lines."""
        led = load_ledger(self.ledger_path)
        lines = []
        for key, e in list(led.items()):
            k, i, sub, _ = parse_ledger_key(key)
            name = change_name(key)
            if k >= len(self.ss):
                lines.append('%s NOT put back: that drive is not on the cable now (connect the Two knob demo)' % name)
                continue
            fmt = e.get('fmt', '<H')
            raw = struct.pack(fmt, int(e['original']))
            try:
                self.ss[k].sdo_write(i, sub, raw)
                ok = self.sdo_read(i, sub, k) == raw
            except Exception:
                ok = False
            if ok:
                del led[key]
                lines.append('%s put back to %d (confirmed)' % (name, e['original']))
            else:
                lines.append('%s NOT put back' % name)
        save_ledger(led, self.ledger_path)
        return lines

    def request_state(self, op):
        pysoem = self.pysoem
        self.m.state = pysoem.OP_STATE if op else pysoem.SAFEOP_STATE
        self.m.write_state()

    def request_preop(self):
        self.m.state = self.pysoem.PREOP_STATE
        self.m.write_state()

    def read_state(self):
        self.m.read_state()
        st = min(x.state & 0x0F for x in self.ss) | (0x10 if any(x.state & 0x10 for x in self.ss) else 0)
        names = {1: 'INIT', 2: 'PRE-OP', 3: 'BOOT', 4: 'SAFE-OP', 8: 'OP'}
        return names.get(st & 0x0F, hex(st)) + (' +ERROR' if st & 0x10 else ''), st & 0x0F

    def exchange(self, out):
        self.s.output = out
        self.m.send_processdata()
        wkc = self.m.receive_processdata(2000)
        return bytes(self.s.input), wkc >= self.expected_wkc, self.m.dc_time

    def exchange_all(self, outs):
        """v0.4.0: one frame for every drive. outs = one output per drive; returns (inputs, ok, dc_time)."""
        for s, o in zip(self.ss, outs):
            s.output = o
        self.m.send_processdata()
        wkc = self.m.receive_processdata(2000)
        return [bytes(s.input) for s in self.ss], wkc >= self.expected_wkc, self.m.dc_time

    def close(self):
        if not self.m:
            return
        pysoem = self.pysoem
        try:
            # Order matters (the known-good EtherCAT shutdown order): leave OP with SYNC0 still running,
            # and disarm SYNC0 only after INIT. A drive in OP/SAFE-OP whose SYNC0 vanishes reports a
            # sync / state-switch error (ErC1.2 seen twice on 18 Nov with the old order).
            self.m.state = pysoem.PREOP_STATE
            self.m.write_state()
            self.m.state_check(pysoem.PREOP_STATE, 200_000)
            self.restored = []
            self.restore_failed = False
            led = load_ledger(self.ledger_path)
            for (k, i, sub), raw in self.saved.items():
                key = ledger_key(i, sub, k)
                name = change_name(key)
                ok = False
                for _ in range(3):
                    try:
                        self.ss[k].sdo_write(i, sub, raw)
                        ok = self.sdo_read(i, sub, k) == raw
                    except Exception:
                        ok = False
                    if ok:
                        break
                    time.sleep(0.1)
                if ok:
                    led.pop(key, None)
                    self.restored.append('%s restored' % name)
                else:
                    self.restore_failed = True
                    self.restored.append('%s NOT RESTORED' % name)
            try:
                save_ledger(led, self.ledger_path)
            except OSError as e:          # 3 Dec: never let a locked file stop the shutdown below
                self.restored.append('(could not update drive_changes.json: %s; the next Connect checks it again)' % e)
            self.saved = {}
            self.m.state = pysoem.INIT_STATE
            self.m.write_state()
            self.m.state_check(pysoem.INIT_STATE, 200_000)
            if self.mapped:
                for s in self.ss:
                    s.dc_sync(False, self.cycle_ns)
        finally:
            self.m.close()
            self.m = None


# =============================================================================================
class FakeBus:
    """A software A6: CiA402 state machine, 1704h/1B02h byte layout, torque limits, motor physics.
    Outputs are only acted on in OP, as on the real drive."""
    kind = 'Fake drive'

    def __init__(self, counts_per_rev=131072, cycle_ns=1_000_000, reversed_hw=False):
        self.cpr = counts_per_rev
        self.hw_sign = -1 if reversed_hw else 1     # test hook: a drive whose positive is anticlockwise
        self.dt = cycle_ns / 1e9
        self.C = hk.Const(counts_per_rev=counts_per_rev)
        self.motor = hk.SimMotor(self.C)
        self.motor.MAX_HAND = 0.06
        self.state = 'INIT'
        self.ds = 'Switch on disabled'
        self.fault_code = 0
        self.panel_code = 0
        self.max_torque = 1000        # 6072 default (100 % rated)
        self.pending_tau = 0.0
        self.prev_cw = 0
        self.dc = 0
        self.drop_frames = 0          # test hook: simulate lost frames
        self.stall_ms = 0             # test hook: simulate a PC stall
        self.speed = None             # v0.2.15: {'Kv', 'Ti'} when speed mode was started
        self.vt_q = []                # target speeds on their way to the drive (same delay as torque)
        self.mode_was = MODE_CST
        self.fault_on_mode_switch = False   # test hook

    def open(self):
        self.state = 'PRE-OP'
        return {'slaves': 1, 'name': 'FAKE-A6-EC', 'man': 0, 'id': 0}

    def read_info(self, k=0):
        return {'Device name': 'FAKE-A6-EC (software drive)', 'Software version': 'fake',
                'U42.10 drive model code': 0, 'U42.11 motor model code': 0,
                'Statusword': self._sw(), 'Fault code (603F)': self.fault_code,
                'Panel fault code (203F)': self.panel_code, 'Mode in use (6061)': 0,
                'Position (6064)': self.motor.counts(), 'Max torque 6072 (0.1 % rated)': self.max_torque,
                'Max speed 607F': 104857600, 'Torque limit + 60E0': 3000, 'Torque limit - 60E1': 3000,
                'Polarity 607E': 0, 'C00.01 forward direction': 0, 'Gear ratio 6091:1 (motor)': 1, 'Gear ratio 6091:2 (shaft)': 1,
                'C06.20 runaway protection': 1, 'C13.05 sync mode': 2,
                'C01.0B 2nd torque filter (Hz)': 200, 'Sync type 1C32:1': 2,
                'C00.06 load inertia ratio (%)': 100, 'C01.01 speed loop gain (0.1 Hz)': 250,
                'C01.02 speed loop integral (0.01 ms)': 5685, 'C01.03 torque filter (Hz)': 112}

    def sdo_read(self, index, sub, k=0):
        if index == 0x203F:
            return struct.pack('<I', self.panel_code)
        return None

    def read_position(self, k=0):
        # In PRE-OP the shaft still moves if a hand turns it.
        for _ in range(50):
            self._physics(0.0)
        return self.hw_sign * self.motor.counts(), self._sw(), self.fault_code

    def start_cyclic(self, hard_cap_units, leave_runaway=False, speed_loop=None, torque_filter_hz=None):
        self.runaway_note = 'Fake drive: C06.20 left as it is.' if leave_runaway else ''
        if torque_filter_hz:
            self.runaway_note += ' Fake drive: C01.03 torque filter %d Hz for this session.' % int(torque_filter_hz)
        if speed_loop:
            hz = speed_loop['gain_units'] / 10
            self.speed = {'Kv': speed_kv(hz, 1.0), 'Ti': SPEED_TI_MAX / 1e5}
            self.runaway_note += ' Fake drive: speed loop %.1f Hz.' % hz
        else:
            self.speed = None
        self.max_torque = int(hard_cap_units)
        self.state = 'SAFE-OP'
        self.expected_wkc = 3

    def request_state(self, op):
        self.state = 'OP' if op else 'SAFE-OP'

    def request_preop(self):
        self.state = 'PRE-OP'

    def read_state(self):
        return self.state, {'INIT': 1, 'PRE-OP': 2, 'SAFE-OP': 4, 'OP': 8}[self.state]

    def inject_fault(self, panel=0x060, bus=0x8400):
        self.fault_code = bus
        self.panel_code = panel
        self.ds = 'Fault'

    def _sw(self):
        return {'Not ready': 0x00, 'Switch on disabled': 0x40, 'Ready to switch on': 0x21,
                'Switched on': 0x23, 'Operation enabled': 0x27, 'Quick stop active': 0x07,
                'Fault': 0x08}[self.ds] | 0x0200

    def _cia402(self, cw):
        rising_reset = (cw & 0x80) and not (self.prev_cw & 0x80)
        self.prev_cw = cw
        ds = self.ds
        if ds == 'Fault':
            if rising_reset and FAULT_BY_PANEL.get(self.panel_code, {}).get('resettable', True):
                self.ds = 'Switch on disabled'
                self.fault_code = self.panel_code = 0
            return
        if cw & 0x02 == 0:
            self.ds = 'Switch on disabled'
        elif cw & 0x87 == 0x06:
            self.ds = 'Ready to switch on' if ds != 'Not ready' else ds
        elif cw & 0x8F == 0x07 and ds in ('Ready to switch on', 'Operation enabled'):
            self.ds = 'Switched on'
        elif cw & 0x8F == 0x0F and ds in ('Switched on', 'Operation enabled'):
            self.ds = 'Operation enabled'

    def _physics(self, tau):
        tau = self.motor.delay(tau)
        for _ in range(10):
            self.motor.step(self.dt / 10, tau)

    def exchange(self, out):
        if self.stall_ms:
            time.sleep(self.stall_ms / 1000)
            self.stall_ms = 0
        cw, tpos, tvel, torque, mode, probe, maxvel, lp, ln = struct.unpack(RX_FMT, out)
        if self.state == 'OP':
            self._cia402(cw)
        elif self.ds == 'Operation enabled':
            self.ds = 'Switch on disabled'           # leaving OP drops the power stage
        tau = 0.0
        if self.ds == 'Operation enabled' and mode == MODE_CSV and self.speed:
            # v0.2.15: the fake drive's speed loop (same model as the simulator's SimMotor.step_csv)
            if self.mode_was != MODE_CSV:
                self.motor.csv_reset()
                if self.fault_on_mode_switch:
                    self.inject_fault()
            self.mode_was = MODE_CSV
            self.vt_q.append(self.hw_sign * tvel * TAU_ / self.cpr)
            vt = self.vt_q.pop(0) if len(self.vt_q) > self.C.SIM_DELAY_TICKS + 1 else 0.0
            cap = min(lp, ln, self.max_torque) / 1000 * self.C.RATED_NM
            for _ in range(10):
                self.motor.step_csv(self.dt / 10, vt, self.speed['Kv'], self.speed['Ti'], cap)
            self.pending_tau = 0.0
            self.dc += int(self.dt * 1e9)
            tq = int(round(self.hw_sign * self.motor.tauAct / self.C.RATED_NM * 1000))
            inp = struct.pack(TX_FMT, self.fault_code, self._sw(), self.hw_sign * self.motor.counts(), tq,
                              MODE_CSV, 0, 0, 0, 0)
            return inp, True, self.dc
        self.mode_was = mode
        self.vt_q = []
        if self.ds == 'Operation enabled' and mode == MODE_CST:
            if maxvel == 0:
                tau = -2.0 * self.motor.w            # 607F = 0 pins the shaft on the A6
            else:
                units = max(-min(ln, self.max_torque), min(torque, lp, self.max_torque))
                tau = self.hw_sign * units / 1000 * self.C.RATED_NM
        applied = self.pending_tau
        self.pending_tau = tau                       # one-cycle delay, as over EtherCAT
        self._physics(applied)
        self.dc += int(self.dt * 1e9)
        if self.drop_frames > 0:
            self.drop_frames -= 1
            return bytes(TX_LEN), False, self.dc
        tq = int(round(self.hw_sign * self.motor.tauAct / self.C.RATED_NM * 1000))
        inp = struct.pack(TX_FMT, self.fault_code, self._sw(), self.hw_sign * self.motor.counts(), tq,
                          MODE_CST if self.state == 'OP' else 0, 0, 0, 0, 0)
        return inp, True, self.dc

    def close(self):
        self.state = 'INIT'


# =============================================================================================
class FakePairBus:
    """v0.4.0 Two knob demo without hardware: two FakeBus drives behind one EcatBus-style interface."""
    kind = 'Fake drives (2)'
    n_drives = 2

    def __init__(self, counts_per_rev=131072, cycle_ns=1_000_000, reversed_hw=False):
        self.drives = [FakeBus(counts_per_rev, cycle_ns, reversed_hw), FakeBus(counts_per_rev, cycle_ns, reversed_hw)]
        self.motor = self.drives[0].motor
        self.motors = [d.motor for d in self.drives]
        self.hw_sign = self.drives[0].hw_sign
        self.runaway_note = ''
        self.drop_frames = 0
        self.stall_ms = 0

    def open(self):
        for d in self.drives:
            d.open()
        return {'slaves': 2, 'name': 'FAKE-A6-EC + FAKE-A6-EC', 'man': 0, 'id': 0}

    def read_info(self, k=0):
        return self.drives[k].read_info()

    def sdo_read(self, index, sub, k=0):
        return self.drives[k].sdo_read(index, sub)

    def read_position(self, k=0):
        return self.drives[k].read_position()

    def start_cyclic(self, hard_cap_units, leave_runaway=False, speed_loop=None, torque_filter_hz=None):
        if speed_loop:
            raise RuntimeError('Speed mode is not available in the Two knob demo.')
        for d in self.drives:
            d.start_cyclic(hard_cap_units, leave_runaway)
        self.runaway_note = 'Fake drives: C06.20 left as it is.' if leave_runaway else ''
        if torque_filter_hz:
            self.runaway_note += ' Fake drives: C01.03 torque filter %d Hz on both for this session.' % int(torque_filter_hz)
        self.expected_wkc = 6

    def request_state(self, op):
        for d in self.drives:
            d.request_state(op)

    def request_preop(self):
        for d in self.drives:
            d.request_preop()

    def read_state(self):
        order = {'INIT': 1, 'PRE-OP': 2, 'SAFE-OP': 4, 'OP': 8}
        return min((d.read_state() for d in self.drives), key=lambda x: order[x[0]])

    def inject_fault(self, panel=0x060, bus=0x8400, k=1):
        self.drives[k].inject_fault(panel, bus)

    def exchange_all(self, outs):
        if self.stall_ms:
            time.sleep(self.stall_ms / 1000)
            self.stall_ms = 0
        res = [d.exchange(o) for d, o in zip(self.drives, outs)]
        dc = res[0][2]
        if self.drop_frames > 0:
            self.drop_frames -= 1
            return [bytes(TX_LEN)] * 2, False, dc
        return [r[0] for r in res], all(r[1] for r in res), dc

    def close(self):
        for d in self.drives:
            d.close()
