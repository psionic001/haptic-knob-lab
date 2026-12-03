"""
v0.4.0 Two knob demo: drive_link.EcatBus with n_drives=2 against a MOCK pysoem (no network traffic).
  - refuses 1 or 3+ devices, accepts exactly 2; a normal session still refuses 2
  - C06.20 recorded per drive (drive 2's ledger key is '2/2006:21'), both put back and verified on close
  - both drives get the PDO assignment and SYNC0; one frame carries both
  - a restore that fails on drive 2 only is reported and kept in the ledger
  - a normal (one-drive) session lists drive 2's leftover but never writes it to drive 1
Run:  python tools/mock_pair_test.py
"""
import os
import struct
import sys
import tempfile
import types

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

calls = []
mock = types.ModuleType('pysoem')
mock.INIT_STATE, mock.PREOP_STATE, mock.SAFEOP_STATE, mock.OP_STATE = 1, 2, 4, 8
N_ON_CABLE = [2]


class Slave:
    man, id = 0x00000A88, 0x0A880002
    al_status = 0

    def __init__(self, k):
        self.k = k
        self.name = 'A6-EC#%d' % (k + 1)
        self.state = 2
        self.od = {(0x6064, 0): struct.pack('<i', 1000 * (k + 1)), (0x6041, 0): struct.pack('<H', 0x0250),
                   (0x603F, 0): struct.pack('<H', 0), (0x1008, 0): b'A6-EC\x00',
                   (0x2006, 0x21): struct.pack('<H', 1), (0x2001, 0x04): struct.pack('<H', 112 + k)}
        self.output = bytes(0)
        self.input = bytes(25)
        self.config_func = None
        self.fail_writes = False

    def sdo_read(self, i, s, size=None):
        calls.append(('sdo_read', self.k, hex(i), s))
        if (i, s) not in self.od:
            raise Exception('SdoError abort')
        return self.od[(i, s)]

    def sdo_write(self, i, s, data, ca=False):
        if self.fail_writes:
            raise Exception('link lost')
        calls.append(('sdo_write', self.k, hex(i), s, data.hex()))
        self.od[(i, s)] = data

    def dc_sync(self, act, sync0_cycle_time, sync0_shift_time=0, sync1_cycle_time=None):
        calls.append(('dc_sync', self.k, act))


class Master:
    def __init__(self):
        self.slaves = [Slave(k) for k in range(N_ON_CABLE[0])]
        self.state = 0
        self.expected_wkc = 6
        self.dc_time = 0

    def open(self, ifname): calls.append(('open',))
    def config_init(self): return len(self.slaves)
    def config_dc(self): calls.append(('config_dc',)); return True

    def config_map(self):
        calls.append(('config_map',))
        for s in self.slaves:
            s.config_func(0)
            s.output = bytes(23)
            s.input = bytes(25)
        return 96

    def state_check(self, st, timeout=50000):
        for s in self.slaves:
            s.state = st
        return st

    def write_state(self):
        calls.append(('write_state', self.state))
        for s in self.slaves:
            s.state = self.state

    def read_state(self): return min(s.state for s in self.slaves)
    def send_processdata(self): calls.append(('send', tuple(s.output for s in self.slaves)))
    def receive_processdata(self, timeout=2000): return 6
    def close(self): calls.append(('close',))


mock.Master = Master
mock.find_adapters = lambda: []
sys.modules['pysoem'] = mock

import drive_link as dl  # noqa: E402

ok = True


def check(name, cond, detail=''):
    global ok
    ok &= bool(cond)
    print(('PASS ' if cond else 'FAIL ') + name + (('  -- ' + str(detail)) if detail else ''))


LEDGER = os.path.join(tempfile.mkdtemp(), 'drive_changes.json')   # never the real ledger


def bus(n_drives=2):
    x = dl.EcatBus(r'\Device\NPF_{TEST}', n_drives=n_drives)
    x.ledger_path = LEDGER
    return x


# --- device counts
for n, want_ok in ((1, False), (2, True), (3, False), (6, False)):
    N_ON_CABLE[0] = n
    try:
        bus().open()
        res = True
    except RuntimeError as e:
        res = False
        msg = str(e)
    check('Two knob demo with %d device(s) on the cable: %s' % (n, 'accepted' if want_ok else 'refused'),
          res == want_ok, '' if res else msg[:90])
N_ON_CABLE[0] = 2
try:
    bus(1).open()
    check('a normal session refuses 2 devices', False)
except RuntimeError as e:
    check('a normal session refuses 2 devices', True, str(e)[:70])

# --- (3 Dec) the app's connect: one or two drives, whichever is on the cable (n_drives=0)
for n, want in ((1, 1), (2, 2), (3, None), (6, None)):
    N_ON_CABLE[0] = n
    try:
        x = bus(0)
        x.open()
        got = x.n_drives
    except RuntimeError as e:
        got = None
    check('auto count with %d device(s): %s' % (n, 'runs %d knob(s)' % want if want else 'refused'), got == want, got)
N_ON_CABLE[0] = 2

# --- a full session
calls.clear()
b = bus()
ident = b.open()
check('both drives named', ident['name'] == 'A6-EC#1 + A6-EC#2', ident['name'])
check('stage 1 reads each drive', b.read_position(0)[0] == 1000 and b.read_position(1)[0] == 2000)
check('stage 1 writes nothing', not [c for c in calls if c[0] == 'sdo_write'])
b.start_cyclic(500)
led = dl.load_ledger(LEDGER)
check('C06.20 recorded for drive 1 (old key) and drive 2 (2/ key)', set(led) == {'2006:21', '2/2006:21'}, sorted(led))
w = [c for c in calls if c[0] == 'sdo_write' and c[2] == '0x2006']
check('C06.20 = 0 written to both drives', sorted(c[1] for c in w) == [0, 1] and all(c[4] == '0000' for c in w), w)
for k in (0, 1):
    seq = [c[2] + ':' + str(c[3]) for c in calls if c[0] == 'sdo_write' and c[1] == k and c[2] in ('0x1c12', '0x1c13')]
    check('drive %d gets the PDO assignment' % (k + 1), seq == ['0x1c12:0', '0x1c13:0', '0x1c12:1', '0x1c12:0',
                                                               '0x1c13:1', '0x1c13:0'], seq)
check('SYNC0 armed on both', sorted(c[1] for c in calls if c[0] == 'dc_sync' and c[2]) == [0, 1])
check('note names drive 2', 'Drive 2 C06.20' in b.runaway_note, b.runaway_note)
o1, o2 = dl.pack_out(cw=6, torque=11), dl.pack_out(cw=6, torque=22)
calls.clear()
inps, good, _ = b.exchange_all([o1, o2])
sent = [c for c in calls if c[0] == 'send']
check('one frame carries both outputs', len(sent) == 1 and sent[0][1] == (o1, o2))
check('one input per drive', len(inps) == 2 and good)
b.close()
check('both put back and verified', b.restored == ['C06.20 runaway protection restored',
                                                    'Drive 2 C06.20 runaway protection restored'] and not b.restore_failed,
      b.restored)
check('ledger cleared', not dl.load_ledger(LEDGER))
check('SYNC0 disarmed on both', sorted(c[1] for c in calls if c[0] == 'dc_sync' and not c[2]) == [0, 1])

# --- (3 Dec) the torque-filter test on two drives: recorded per drive, written to both, both put back
calls.clear()
b = bus()
b.open()
b.start_cyclic(500, torque_filter_hz=400)
led = dl.load_ledger(LEDGER)
check('C01.03 recorded for both drives', {'2001:4', '2/2001:4'} <= set(led) or {'2001:04', '2/2001:04'} <= set(led), sorted(led))
w = [c for c in calls if c[0] == 'sdo_write' and c[2] == '0x2001' and c[3] == 4]
check('C01.03 = 400 written to both drives', sorted(c[1] for c in w) == [0, 1] and all(c[4] == '9001' for c in w), w)
b.close()
back = [dl.decode_value(b.ss[k].od[(0x2001, 4)], '<H') for k in (0, 1)]
check('both drives put back to their own C01.03 (112, 113)', back == [112, 113] and not b.restore_failed, (back, b.restored))
check('ledger cleared after the filter test', not dl.load_ledger(LEDGER))

# --- restore fails on drive 2 only
b = bus()
b.open()
b.start_cyclic(500)
b.ss[1].fail_writes = True
b.close()
check('drive 2 restore failure reported', b.restore_failed and 'Drive 2 C06.20 runaway protection NOT RESTORED' in b.restored,
      b.restored)
led = dl.load_ledger(LEDGER)
check('ledger keeps drive 2 only', set(led) == {'2/2006:21'} and led['2/2006:21']['original'] == 1, led)

# --- next session with ONE drive: drive 2's leftover is listed, never written to drive 1
N_ON_CABLE[0] = 1
b = bus(1)
b.open()
calls.clear()
pend = b.pending_changes()
check('one-drive session lists drive 2 as not on the cable', pend and pend[0]['now'] == 'not on the cable now', pend)
lines = b.restore_pending()
check('and does not write it to drive 1', not [c for c in calls if c[0] == 'sdo_write'], lines)
check('ledger still holds it', '2/2006:21' in dl.load_ledger(LEDGER))
b.close()

# --- two-drive session: put back works for drive 2
N_ON_CABLE[0] = 2
b = bus()
b.open()
b.ss[1].od[(0x2006, 0x21)] = struct.pack('<H', 0)          # what drive 2 kept
lines = b.restore_pending()
check('two-drive session puts drive 2 back', any('confirmed' in x for x in lines) and not dl.load_ledger(LEDGER), lines)
check('drive 2 holds its own value again', b.ss[1].od[(0x2006, 0x21)] == struct.pack('<H', 1))
b.close()

# --- speed mode is refused in a pair session
b = bus()
b.open()
try:
    b.start_cyclic(500, speed_loop={'gain_units': 250})
    check('speed mode refused in the Two knob demo', False)
except RuntimeError as e:
    check('speed mode refused in the Two knob demo', True, str(e)[:60])
b.close()

print('\nALL PASS' if ok else '\nSOME FAILED')
sys.exit(0 if ok else 1)
