"""
Checks drive_link.EcatBus against a MOCK pysoem (no network traffic). Catches wrong method names
and checks the order of the setup calls against a known-good sequence:
  C06.20 off (original kept in a ledger) -> config_dc -> config_map (PDO assign 1C12/1C13 + SYNC0 inside the callback)
  -> SAFE-OP -> cyclic -> OP ... -> PRE-OP -> C06.20 restored + verified -> INIT -> close
Run:  python tools/mock_ecat_test.py
"""
import os
import struct
import sys
import types

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

calls = []
mock = types.ModuleType('pysoem')
mock.INIT_STATE, mock.PREOP_STATE, mock.SAFEOP_STATE, mock.OP_STATE = 1, 2, 4, 8


class Slave:
    name, man, id = 'A6-EC', 0x00000A88, 0x0A880002
    state, al_status = 2, 0

    def __init__(self):
        self.od = {(0x6072, 0): struct.pack('<H', 1000), (0x6064, 0): struct.pack('<i', 1234),
                   (0x6041, 0): struct.pack('<H', 0x0250), (0x603F, 0): struct.pack('<H', 0),
                   (0x1008, 0): b'A6-EC\x00', (0x2006, 0x21): struct.pack('<H', 1)}
        self.output = bytes(0)
        self.input = bytes(0)
        self.config_func = None

    def sdo_read(self, i, s, size=None):
        calls.append(('sdo_read', hex(i), s))
        if (i, s) not in self.od:
            raise Exception('SdoError abort')
        return self.od[(i, s)]

    def sdo_write(self, i, s, data, ca=False):
        calls.append(('sdo_write', hex(i), s, data.hex()))
        self.od[(i, s)] = data

    def dc_sync(self, act, sync0_cycle_time, sync0_shift_time=0, sync1_cycle_time=None):
        calls.append(('dc_sync', act, sync0_cycle_time))


class Master:
    def __init__(self):
        self.slaves = [Slave()]
        self.state = 0
        self.expected_wkc = 3
        self.dc_time = 123456789

    def open(self, ifname): calls.append(('open', ifname))
    def config_init(self): calls.append(('config_init',)); return 1
    def config_dc(self): calls.append(('config_dc',)); return True

    def config_map(self):
        calls.append(('config_map',))
        self.slaves[0].config_func(0)
        self.slaves[0].output = bytes(23)
        self.slaves[0].input = bytes(25)
        return 48

    def state_check(self, st, timeout=50000):
        calls.append(('state_check', st)); self.slaves[0].state = st; return st

    def write_state(self): calls.append(('write_state', self.state)); self.slaves[0].state = self.state
    def read_state(self): return self.slaves[0].state
    def send_processdata(self): calls.append(('send',))
    def receive_processdata(self, timeout=2000): return 3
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


import tempfile
LEDGER = os.path.join(tempfile.mkdtemp(), 'drive_changes.json')   # never the real ledger


def bus():
    x = dl.EcatBus(r'\Device\NPF_{TEST}')
    x.ledger_path = LEDGER
    return x


b = bus()
ident = b.open()
check('open + config_init, one slave', ident['slaves'] == 1, ident)
info = b.read_info()
check('stage-1 info reads (missing objects become None, no crash)',
      info['Device name'] == 'A6-EC' and info['C06.20 runaway protection'] == 1 and info['Software version'] is None)
pos = b.read_position()
check('stage-1 position read', pos[0] == 1234 and pos[1] == 0x0250, pos)
writes_before = [c for c in calls if c[0] == 'sdo_write']
check('stage 1 writes NOTHING to the drive', not writes_before, writes_before)
check('no pending changes on a clean drive', b.pending_changes() == [])

b.start_cyclic(500)
seq = [c for c in calls if c[0] in ('sdo_write', 'config_dc', 'config_map', 'dc_sync', 'state_check')]
names = [c[0] if c[0] != 'sdo_write' else 'w' + c[1] + ':' + str(c[2]) + '=' + c[3] for c in seq]
print('     setup order:', ' > '.join(names))
want = ['w0x2006:33=0000', 'config_dc', 'config_map', 'w0x1c12:0=00', 'w0x1c13:0=00', 'w0x1c12:1=0417',
        'w0x1c12:0=01', 'w0x1c13:1=021b', 'w0x1c13:0=01', 'dc_sync', 'state_check']
check('setup order matches the known-good sequence (plus C06.20 = 0; 6072h never written)', names == want)
check('6072h is never written', not any(c[0] == 'sdo_write' and c[1] == '0x6072' for c in calls))
check('C06.20 read back after the write', ('sdo_read', '0x2006', 33) in calls)
led = dl.load_ledger(LEDGER)
check('ledger records the ORIGINAL (1) before the change', led.get('2006:21', {}).get('original') == 1, led)
check('SYNC0 = 1 ms', ('dc_sync', True, 1_000_000) in calls)

inp, good, dc = b.exchange(dl.pack_out(cw=6, max_vel=100))
check('exchange returns 25 input bytes, wkc ok, DC time', len(inp) == 25 and good and dc == 123456789)
check('outputs are 23 bytes', len(b.s.output) == 23)
b.request_state(True)
st = b.read_state()
check('OP request', st[1] == 8, st)
b.close()
check('close: SYNC0 off, C06.20 restored to 1 and confirmed, INIT, close',
      ('dc_sync', False, 1_000_000) in calls and ('sdo_write', '0x2006', 33, '0100') in calls
      and b.restored == ['C06.20 runaway protection restored'] and not b.restore_failed
      and calls[-1] == ('close',), b.restored)
check('ledger cleared after a verified restore', dl.load_ledger(LEDGER) == {} and not os.path.exists(LEDGER))
# Shutdown order (ErC1.2 fix 18 Nov): PRE-OP, restore, INIT, and SYNC0 off only AFTER INIT
i0 = max(i for i, c in enumerate(calls) if c[0] == 'dc_sync' and c[1] is True)
tail = calls[i0:]
pre = next(i for i, c in enumerate(tail) if c[0] == 'write_state' and c[1] == mock.PREOP_STATE)
rst = next(i for i, c in enumerate(tail) if c[0] == 'sdo_write' and c[1] == '0x2006' and c[3] == '0100')
ini = next(i for i, c in enumerate(tail) if c[0] == 'write_state' and c[1] == mock.INIT_STATE)
off = next(i for i, c in enumerate(tail) if c[0] == 'dc_sync' and c[1] is False)
check('close order: PRE-OP -> restore -> INIT -> SYNC0 off', pre < rst < ini < off, (pre, rst, ini, off))

# --- A session whose restore FAILS (link lost) ---
b = bus(); b.open(); b.start_cyclic(500)
real_write = Slave.sdo_write


def broken(self, i, s_, data, ca=False):
    raise Exception('link lost')


Slave.sdo_write = broken
b.close()
Slave.sdo_write = real_write
check('failed restore is reported, not hidden',
      b.restore_failed and b.restored == ['C06.20 runaway protection NOT RESTORED'], b.restored)
check('ledger KEEPS the original after a failed restore', dl.load_ledger(LEDGER).get('2006:21', {}).get('original') == 1)

# --- next session: the drive still holds 0. It must NOT take 0 as the original ---
b = bus(); b.open()
b.s.od[(0x2006, 0x21)] = struct.pack('<H', 0)          # what the drive kept
pend = b.pending_changes()
check('stage 1 sees the pending change', pend and pend[0]['now'] == 0 and pend[0]['original'] == 1, pend)
b.start_cyclic(500)
check('stage 2 uses the ledger original (1), not the drive value (0)', b.saved.get((0, 0x2006, 0x21)) == struct.pack('<H', 1))
b.close()
check('...and Disconnect puts back 1', b.s.od[(0x2006, 0x21)] == struct.pack('<H', 1) and not os.path.exists(LEDGER))

# --- the stage-1 'Put back drive settings' button ---
dl.save_ledger({'2006:21': {'original': 1, 'set': 0, 'fmt': '<H'}}, LEDGER)
b = bus(); b.open()
b.s.od[(0x2006, 0x21)] = struct.pack('<H', 0)
lines = b.restore_pending()
check('Put back button restores and confirms', b.s.od[(0x2006, 0x21)] == struct.pack('<H', 1)
      and 'confirmed' in lines[0] and not os.path.exists(LEDGER), lines)
b.close()

# --- a drive whose own setting is already 0: nothing written, nothing to restore ---
b = bus(); b.open()
b.s.od[(0x2006, 0x21)] = struct.pack('<H', 0)
n0 = len([c for c in calls if c[0] == 'sdo_write' and c[1] == '0x2006'])
b.start_cyclic(500)
n1 = len([c for c in calls if c[0] == 'sdo_write' and c[1] == '0x2006'])
check('C06.20 already 0 (no ledger): no write, no ledger', n0 == n1 and not os.path.exists(LEDGER))
b.close()

# --- C06.20 test option (18 Nov): 'leave alone' writes nothing, records nothing, restores nothing ---
if os.path.exists(LEDGER):
    os.remove(LEDGER)
b = bus(); b.open()
b.s.od[(0x2006, 0x21)] = struct.pack('<H', 1)
n0 = len([c for c in calls if c[0] == 'sdo_write' and c[1] == '0x2006'])
b.start_cyclic(500, leave_runaway=True)
b.close()
n1 = len([c for c in calls if c[0] == 'sdo_write' and c[1] == '0x2006'])
check('leave C06.20 alone: no write (start or close), no ledger, drive still 1',
      n0 == n1 and not os.path.exists(LEDGER) and struct.unpack('<H', b.s.od[(0x2006, 0x21)])[0] == 1
      and 'left as it is (1)' in b.runaway_note, b.runaway_note[:60])

# --- v0.2.15 speed mode: C01.01 / C01.02 written for the session through the ledger, restored at close ---
b = bus(); b.open()
b.s.od[(0x2001, 2)] = struct.pack('<H', 250)       # drive default 25.0 Hz
b.s.od[(0x2001, 3)] = struct.pack('<H', 3184)      # drive default 31.84 ms
n0 = len(calls)
b.start_cyclic(500, speed_loop={'gain_units': 400})
new = [c for c in calls[n0:] if c[0] == 'sdo_write']
check('speed mode: C01.01 = 40.0 Hz and C01.02 = 512.00 ms written before SAFE-OP',
      ('sdo_write', '0x2001', 2, struct.pack('<H', 400).hex()) in new
      and ('sdo_write', '0x2001', 3, struct.pack('<H', 51200).hex()) in new
      and calls.index(('sdo_write', '0x2001', 3, struct.pack('<H', 51200).hex()), n0)
      < calls.index(('config_map',), n0), new)
led = dl.load_ledger(LEDGER)
check('speed mode: ledger keeps both originals (250, 3184)',
      led.get('2001:02', {}).get('original') == 250 and led.get('2001:03', {}).get('original') == 3184, led)
b.close()
check('speed mode: both restored at close and the ledger cleared',
      struct.unpack('<H', b.s.od[(0x2001, 2)])[0] == 250 and struct.unpack('<H', b.s.od[(0x2001, 3)])[0] == 3184
      and not b.restore_failed and dl.load_ledger(LEDGER) == {}, b.restored)
b = bus(); b.open(); n0 = len(calls)
b.start_cyclic(500, leave_runaway=True)
b.close()
check('speed mode off: C01.01 / C01.02 never written',
      not any(c[0] == 'sdo_write' and c[1] == '0x2001' for c in calls[n0:]))

# Refuse a second device on the cable
Master.config_init = lambda self: 7
try:
    dl.EcatBus('x').open()
    check('refuses 7 devices (the rig)', False)
except RuntimeError as e:
    check('refuses 7 devices (the rig)', 'exactly ONE' in str(e), str(e)[:60])

print('\nALL PASS' if ok else '\nSOME FAILED')
sys.exit(0 if ok else 1)
