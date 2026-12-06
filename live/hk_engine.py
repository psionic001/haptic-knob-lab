"""
Haptic Knob Lab - controller (Python port of app/engine.js).

This is the code that runs the real motor. It must stay line-for-line equivalent to
the JavaScript Controller used by the simulator; tools/parity_test.py checks that.
Parameter ranges/defaults come from modes.json, which is generated from engine.js
(tools/export_modes.cjs), so the two cannot drift apart.
"""
import json
import math
import os

TAU = math.pi * 2


def clamp(x, a, b):
    return min(b, max(a, x))


def lerp(a, b, t):
    return a + (b - a) * t


def d2r(d):
    return d * math.pi / 180


def r2d(r):
    return r * 180 / math.pi


def to_rpm(w):
    return w * 60 / TAU


def from_rpm(r):
    return r * TAU / 60


def sign(x):            # JS Math.sign
    return (x > 0) - (x < 0)


def lp_a(fc, dt):
    return 1 - math.exp(-TAU * fc * dt)


class Const:
    # ---- HARD SAFETY CEILING (must match engine.js) ----
    HARD_CAP_PCT = 50
    FULL_CAP_PCT = 100         # v0.3.6 full-power unlock (see engine.js)
    FULL_CAP_MODES = ('free', 'endstop', 'flywheel', 'choc', 'magnet', 'ratchet', 'switch', 'texture', 'menu', 'bungee', 'safe',
                      'pid', 'drone')
    # ----------------------------------------------------
    RATED_NM = 2.39
    PEAK_NM = 8.36
    KT = 0.52
    R_PHASE = 0.47
    COUNTS_PER_REV = 131072
    J_ROTOR = 1.77e-4
    J_KNOB = 0.36e-4
    TORQUE_FILTER_HZ = 112     # bench drive C01.03 (simulator only)
    HOME_RPM = 30              # 3 Dec: Spring / Learn PID first return to zero after a mode change (see engine.js)
    HOME_HANDOFF_DEG = 10
    MAGNET_SNAP_RPM = 40       # Magnet Ends: the pull never drives the knob faster than this (fast impacts on the wall oscillated)
    SIM_DELAY_TICKS = 3        # extra cycles before the drive acts; with the filter ~4 ms, as measured 18 Nov
    TOUCH_DEG = 1.0            # touch to arm: psionic001 18 Nov, keep
    RAMP_S = 0.5               # Spring/PID/Magnet/Flywheel (0.1 s let a released spring reach 167 rpm); see engine.js
    SPEED_MODES = ('drag', 'nonnewt', 'pid')   # v0.2.15: can use the drive's own speed loop (CSV)
    SPEED_TI = 0.512                           # s, C01.02 at its maximum (51200 x 0.01 ms)
    NO_RAMP = ('drag', 'nonnewt', 'setpos', 'backlash')   # only ever resist motion: full strength at once
    FAST_RAMP = ('notch', 'switch', 'texture', 'ratchet', 'endstop', 'menu', 'radio', 'safe')   # a fraction of a step at most: 20 ms
    FAST_RAMP_S = 0.02
    AUTO_START = ('clock',)    # 5 Dec: start without a touch, fading in over AUTO_RAMP_S (see engine.js)
    AUTO_RAMP_S = 3.0
    LATCH_VMAX = 6.3           # 6 Dec Push Latch / Soft-Close Drawer (see engine.js)
    DRAWER_R = 0.02
    DRAWER_DAMP = 60
    DRAWER_CREEP = 1.0
    CHOC_FLIP_NM = 0.6         # 5 Dec Chocolate Wheel flipper (see engine.js)
    CHOC_FLIP_DEG = 7
    CHOC_FRIC_NM = 0.05
    CHOC_HAND_RISE_S = 0.02
    CHOC_HAND_S = 0.3
    CHOC_HAND_KEEP = 0.3
    CLICK_FULL_HZ = 40         # 5 Dec: detent clicks fade out from here... (see engine.js; 5 Dec: was 12)
    CLICK_NONE_HZ = 80         # ...to none here (5 Dec: was 30)
    CLICK_QUIET_N = 30         # 5 Dec: cycles after a click whose reversals the oscillation cut ignores
    CLICK_REV_EXTRA = 0.5      # 5 Dec: extra steps a click the other way needs
    CLICK_HYST = 0.15          # click pulse: steps past the hump before it can fire again
    SING_MAX_FRACTION = 0.15
    SING_MAX_HZ = 250
    HONEY_BACK = 0.01         # v0.3.2 (see engine.js)
    HONEY_BACK_LEN = 0.01
    CLACK_A = 0.5             # v0.3.3 (see engine.js)
    CLACK_W0 = 0.3
    CLACK_W1 = 3.0
    HONEY_KU = 10.0           # v0.3.4 (see engine.js)
    HONEY_TAU = 0.1
    HONEY_W1 = 1.5
    HONEY_W2 = 3.0
    HONEY_W1_DRAG = 8.0       # v0.3.6 (see engine.js)
    HONEY_W2_DRAG = 16.0
    HONEY_KU_DRAG = 8.0
    HONEY_DZ = 1.3            # v0.3.3 (see engine.js)
    NN_RELAX_S = 0.3
    FLY_KC = 2.5
    FLY_WD = 1.4
    FLY_WD_DB = 0.02
    SWITCH_RPM = 20
    HONEY_W_REF = 1.0
    HONEY_K = 2.0             # v0.3.3, was 4 (see engine.js)
    FLY_FF = 0.03
    FLY_DEADBAND = 0.06
    FLY_HAND_S = 0.5
    DRONE_U = 0.6
    DRONE_KC = 2.5
    DRONE_CD = 0.5
    FOLLOW_RPM = 30           # v0.5.0 Responsive modes (see engine.js)
    FOLLOW_SOFT_DEG = 4
    TICK_S = 0.08
    METRO_RPM = 60
    CLOCK_FULL_DEG = 6
    FOLLOW_TICK = 0.6
    FOLLOW_KV = 0.6
    FOLLOW_K = 2.5

    def __init__(self, loop_hz=1000, counts_per_rev=131072):
        self.LOOP_HZ = loop_hz
        self.DT = 1.0 / loop_hz
        self.COUNTS_PER_REV = counts_per_rev
        self.J = self.J_ROTOR + self.J_KNOB
        # Limits set by the DRIVE's delay, measured 18 Nov 2026 on the bench A6: its torque arrives
        # ~4 ms after the command (55 Hz buzz = 1/(4 x delay)). The old 1 ms figures buzzed.
        self.DELAY_S = 0.0045
        self.C_STABLE = 0.4 * math.pi * self.J / self.DELAY_S      # N.m/(rad/s), ~0.06 (half the simulator's edge)
        self.I_BAND = math.radians(10)   # Learn PID: I builds up only within +/-10 deg of zero (v0.2.14)
        self.K_STABLE = 5.0      # N.m/rad: stiffest slope that stayed quiet in the simulator with the 4 ms delay
                                 # and half the seal friction (was 19 for a 1 ms delay)

    def settle_damp(self, K, w):
        return min(2 * 0.5 * math.sqrt(max(K, 0) * self.J), self.C_STABLE) / (1 + (w / 10) ** 2)


def spring_full_deg(stiff):
    return 1800 * math.pow(30 / 1800, stiff / 100)


def _hash(i):
    x = math.sin(i * 127.1 + 311.7) * 43758.5453
    return 2 * (x - math.floor(x)) - 1


def noise(u):
    i = math.floor(u)
    f = u - i
    s = f * f * (3 - 2 * f)
    return lerp(_hash(i), _hash(i + 1), s)


_HERE = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(_HERE, 'modes.json'), encoding='utf-8') as fh:
    SPEC = json.load(fh)
MODE_BY_ID = {m['id']: m for m in SPEC['modes']}
SING_MODES = set(SPEC['singModes'])


def defaults(params):
    return {p['k']: p['def'] for p in params}


def sanitize(params_spec, values):
    """Clamp incoming values to the ranges defined in engine.js. Unknown keys are dropped."""
    out = {}
    for p in params_spec:
        v = values.get(p['k'], p['def'])
        try:
            v = float(v)
        except (TypeError, ValueError):
            v = p['def']
        if p.get('type') == 'choice':
            allowed = [o['v'] for o in p['options']]
            v = v if v in allowed else p['def']
        else:
            v = clamp(v, p['min'], p['max'])
        out[p['k']] = v
    return out


class State:
    def __init__(self):
        self.integ = 0.0
        self.wv = 0.0
        self.wvAngle = None
        self.fh = 0.0
        self.nx = 0.0
        self.pid = {'p': 0.0, 'i': 0.0, 'd': 0.0}
        self.anchor = None
        self.nut = 0.0
        self.tooth = 0
        self.clickIdx = None
        self.clickT = None        # 5 Dec: time of the last detent click (st.now)
        self.clickDir = 0         # 5 Dec: direction of the last detent click
        self.pulseQuiet = 0       # 5 Dec: cycles the oscillation cut still ignores reversals (click pulse)
        self.pulseLeft = 0
        self.pulseN = 0
        self.pulseDir = 0
        self.pulseA = 0.0
        self.e = 0.0
        self.eB = 0.0
        self.gc = 0
        self.hq = None
        self.pE = 0.0
        self.pS = 0.0
        self.ga = None
        self.db = None
        self.dw = 0.0
        self.du = 0.0
        self.di = 0.0
        self.crash = False
        self.wob = 0
        self.wsg = 0
        self.wlast = 0.0
        self.wE = 0.0
        self.wprev = 0.0
        self.menuIdx = 0
        self.station = 0
        self.safeU = None
        self.safeStage = 0
        self.safeBack = 0.0
        self.safeOpen = False
        self.safeExt = 0.0
        self.safeDir = 0
        self.safeRun = 0.0
        self.safeNum = 0
        self.safeVis = 0
        self.safeVisU = None
        self.pairT = 0.0          # v0.4.0 Two knob demo torque, set by Pair
        self.homeSlow = False     # 3 Dec: first return into the mode's rest zone after a mode change is slow
        self.homeLo = 0.0
        self.homeHi = 0.0
        self.pairLim = 0.0        # v0.4.0 gearbox: speed knob A may be driven to (rpm), set by Pair
        self.now = 0.0            # v0.5.0 Responsive: clock seconds this cycle (time + clockOff)
        self.ftgt = 0.0           # ... the target angle the knob follows (rad from zero)
        self.flim = 0.0           # ... speed the motor may drive it to (rpm)
        self.clkN = None          # ... Clock: last whole second (tick)
        self.beatN = None         # ... Metronome: last beat
        self.fx = None            # ... the rate-limited stand-in for the target (rad from zero)
        self.fwalk = False        # ... Clock: still walking to the right time after the start
        self.flipU = None         # 5 Dec Chocolate Wheel: last peg position past the flipper (rad)
        self.latch = None         # 6 Dec Push Latch: catch closed? (None = decide from where the knob is)
        self.lArm = True          # ... the next bottoming-out may move the catch
        self.lT = 0.0             # ... how long the door has been settled (s)
        self.flipS = 0            # 5 Dec ... the side the blade is bent to by a peg (0 = hanging straight)
        self.fcatch = False       # ... catching up to it (no ticks meanwhile)


def pulse_fire(st, sharp, direction, cap):
    """Click pulse (see engine.js): open-loop doublet, 8 ms soft .. 2 ms sharp."""
    x = sharp / 100
    st.pulseN = 2 * int(_js_round(4 - 3 * x))
    st.pulseLeft = st.pulseN
    st.pulseDir = direction
    st.pulseA = cap * (0.3 + 0.5 * x)
    st.pulseQuiet = Const.CLICK_QUIET_N


def pulse_torque(st):
    if st is None or not st.pulseLeft > 0:
        return 0.0
    i = st.pulseN - st.pulseLeft
    st.pulseLeft -= 1
    return (-1 if i < st.pulseN / 2 else 1) * st.pulseDir * st.pulseA


def detent_click(C, st, sharp, u, cap):
    if st is None or not sharp > 0:
        return
    if st.clickIdx is None:
        st.clickIdx = math.floor(u + 0.5)
        return
    h = 0.5 + C.CLICK_HYST          # 5 Dec: a click the other way needs CLICK_REV_EXTRA more (see engine.js)
    hu = h + (C.CLICK_REV_EXTRA if st.clickDir == -1 else 0)
    hd = h + (C.CLICK_REV_EXTRA if st.clickDir == 1 else 0)
    d = 0
    if u > st.clickIdx + hu:
        d = 1
    elif u < st.clickIdx - hd:
        d = -1
    if not d:
        return
    st.clickIdx = math.floor(u + 0.5)
    # 5 Dec: clicks fade out as they come faster (see engine.js detentClick)
    dt = 1.0 if st.clickT is None else st.now - st.clickT
    st.clickT = st.now
    same = d == st.clickDir
    st.clickDir = d
    f = clamp((C.CLICK_NONE_HZ - 1 / max(dt, 1e-3)) / (C.CLICK_NONE_HZ - C.CLICK_FULL_HZ), 0, 1)
    if f > 0:
        pulse_fire(st, sharp, d, cap)
        st.pulseA *= f
        if not same:
            st.pulseQuiet = 0


def wrap_pi(x):
    """v0.5.0: angle into [-pi, pi) (see engine.js wrapPi)"""
    return x - TAU * math.floor((x + math.pi) / TAU)


def follow(C, p, th, tgt, wt, w, cap, st, wrap):
    """v0.5.0 Responsive: soft spring + damper toward a rate-limited stand-in for the target (see engine.js follow)"""
    F = (p['strength'] / 100) * cap
    k = F / d2r(C.FOLLOW_SOFT_DEG)
    limited = False
    if k > C.FOLLOW_K:
        k = C.FOLLOW_K
        limited = True
    c = min(2 * 0.7 * math.sqrt(k * C.J), C.C_STABLE)
    x = th - wrap_pi(th - tgt) if wrap else tgt
    xv = wt
    if st is not None:
        if st.fx is None:
            st.fx = th
        d = wrap_pi(tgt - st.fx) if wrap else tgt - st.fx
        lim = (abs(wt) + from_rpm(C.FOLLOW_RPM)) * C.DT
        E = d2r(C.FOLLOW_SOFT_DEG)
        x = st.fx + clamp(d, -lim, lim)
        st.fcatch = abs(d) > lim                  # (no ticks while catching up)
        if st.fcatch:
            xv = clamp(d, -lim, lim) / C.DT       # catching up (see engine.js)
        x = th + clamp(x - th, -E, E)
        st.fx = x
    ff = min(F, C.FLY_FF) * math.tanh(xv / 0.1) if xv == wt else 0.0
    T = clamp(-k * (th - x), -F, F) - c * (w - xv) + ff
    vc = from_rpm(C.FOLLOW_RPM)            # push like a speed servo (see engine.js)
    if T > 0:
        T = min(T, C.FOLLOW_KV * C.C_STABLE * (max(wt, 0) + vc - w))
    elif T < 0:
        T = max(T, C.FOLLOW_KV * C.C_STABLE * (min(wt, 0) - vc - w))
    return T, limited


def pid_gains(C, p):
    """Learn PID gains, shared by the torque and speed-loop versions."""
    kp = (p['p'] / 100) ** 1.5 * 0.8 * C.K_STABLE
    ki = (p['i'] / 100) * 40
    return kp, ki


def pid_integrate(C, th, cap, st, kp, ki):
    """Learn PID I term (v0.2.14 rules): builds only near zero, drains elsewhere and after crossing."""
    if st is None:
        return 0.0
    if ki > 0:
        if abs(th) < C.I_BAND:
            st.integ += th * C.DT
        else:
            st.integ *= 1 - C.DT / 0.1
        if th * st.integ < 0:
            st.integ *= 1 - C.DT / 0.05
        lim = 0.25 * cap / max(kp * ki, 1e-6)
        st.integ = clamp(st.integ, -lim, lim)
    else:
        st.integ = 0.0
    return -kp * ki * st.integ


def speed_command(C, mid, p, th, w, cap, st, Kv, ramp, lim_rpm):
    """v0.2.15 speed mode (CSV). The drive's speed loop resists any speed with Kv (N.m per rad/s),
    inside the drive with almost no delay. We set how much of that is felt by sending a target speed:
    vt = (1 - D/Kv) * w  gives damping D (0 .. Kv), and a P/I torque T is added as T/Kv.
    Returns (vt in rad/s, the damping D in use)."""
    tpi = 0.0
    if mid == 'drag':
        D = Kv * min(1.0, p['amount'] / 200)
    elif mid == 'nonnewt':
        # cornflour: thin when stirred slowly, nearly solid once past the thickening speed
        Db = Kv * 0.25 * p['base'] / 100
        Dt = max(Db, Kv * p['thick'] / 100)
        vth = from_rpm(lerp(150, 15, p['shock'] / 100))
        x = (abs(w) / vth) ** 4
        D = Db + (Dt - Db) * x / (1 + x)
    else:
        kp, ki = pid_gains(C, p)
        D = Kv * p['d'] / 100
        i_t = pid_integrate(C, th, cap, st, kp, ki)
        tpi = -kp * th + i_t
        if st is not None:
            st.pid = {'p': -kp * th, 'i': i_t, 'd': -D * w}
    D = min(D, Kv) * ramp
    lim = from_rpm(lim_rpm)
    vt = (1 - D / Kv) * w + clamp(ramp * tpi / Kv, -lim, lim)
    return vt, D


def honey(C, st, key, w, K, Tc, c, Tmax, w1=None, w2=None, ku=None):
    """v0.3 honey element: stiff spring in series with a yield + viscous fluid (see engine.js).
    v0.3.2: unloads per angle moved back (not per time), plus a damper across the spring."""
    e0 = getattr(st, key) or 0.0
    e = e0 + w * C.DT
    drop = 0.0
    b = getattr(st, key + 'B', 0.0) or 0.0
    b = min(2 * C.HONEY_BACK, b + abs(w) * C.DT) if w * e < 0 else max(0.0, b - abs(w) * C.DT)
    setattr(st, key + 'B', b)
    if w * e < 0 and b > C.HONEY_BACK:          # v0.3.4: gentle let-go while a hand eases off (see engine.js)
        full = abs(e) * (1 - math.exp(-abs(w) * C.DT / C.HONEY_BACK_LEN))
        w1 = C.HONEY_W1 if w1 is None else w1
        w2 = C.HONEY_W2 if w2 is None else w2
        sf = clamp((abs(w) - w1) / (w2 - w1), 0, 1)
        ku = C.HONEY_KU if ku is None else ku
        d = min(full, ku / K * abs(w) * C.DT + sf * full)
        d = min(abs(e), d + abs(e) * (1 - math.exp(-C.DT / C.HONEY_TAU)))
        drop = sign(e) * d
        e -= drop
    f = K * abs(e)
    if f > Tc:
        x = (f - Tc) * math.exp(-K * C.DT / c) if c > 1e-9 else 0.0
        e = sign(e) * (Tc + x) / K
    em = Tmax / K
    e = clamp(e, -em, em)
    setattr(st, key, e)
    D = min(C.HONEY_DZ * math.sqrt(K * C.J), C.C_STABLE)
    # v0.3.3: no passivity cut (see engine.js)
    return clamp(-K * e - D * (e - e0 + drop) / C.DT, -Tmax, Tmax)

def safe_step(st, p, u, cap):
    """v0.3.1 Safe Dial combination (see engine.js safeStep)."""
    H = 1.5                       # v0.3.5 (see engine.js)

    def mod(n):
        return n % 100

    def near(a, b):
        return min(mod(a - b), mod(b - a)) <= 1

    n1 = mod(math.floor(p['n1'] + 0.5))
    n2 = mod(math.floor(p['n2'] + 0.5))
    n3 = mod(math.floor(p['n3'] + 0.5))
    num = math.floor(u + 0.5)
    if st.safeU is None:
        st.safeU = u
        st.safeExt = u
        st.safeDir = 0
        st.safeRun = 0.0
        st.safeNum = num
        st.safeVisU = None
        return
    st.safeU = u
    if st.safeDir == 0:
        if abs(u - st.safeExt) > H:
            st.safeDir = sign(u - st.safeExt)
            st.safeRun = abs(u - st.safeExt)
            st.safeExt = u
    elif (u - st.safeExt) * st.safeDir > 0:
        st.safeRun += abs(u - st.safeExt)
        st.safeExt = u
    elif (st.safeExt - u) * st.safeDir > H:
        at = mod(math.floor(st.safeExt + 0.5))
        was = st.safeDir
        if st.safeStage == 0:
            if was > 0 and st.safeRun >= 300 - H and near(at, n1):
                st.safeStage = 1
                st.safeVis = 0
                st.safeVisU = None
        elif st.safeStage == 1 and was < 0 and st.safeVis == 2 and near(at, n2):
            st.safeStage = 2
        else:
            st.safeStage = 0
            st.safeVis = 0
            st.safeVisU = None
        st.safeDir = -was
        st.safeRun = abs(u - st.safeExt)
        st.safeExt = u
    k = 0
    while k < 8 and st.safeNum != num:
        k += 1
        d = sign(num - st.safeNum)
        st.safeNum += d
        n = mod(st.safeNum)
        if st.safeStage == 0 and d > 0 and n == n1 and st.safeRun >= 300 - H:
            pulse_fire(st, 100, -d, cap)
        elif st.safeStage == 1 and d < 0 and n == n2 and (st.safeVisU is None or st.safeVisU - u > 50):
            st.safeVis += 1
            st.safeVisU = u
            pulse_fire(st, 100, -d, cap)
        elif st.safeStage == 2 and d > 0 and n == n3:
            st.safeOpen = True
            st.safeStage = 0
            st.safeVis = 0
            pulse_fire(st, 100, -d, cap)
    if st.safeNum != num:
        st.safeNum = num


def honey_steady(w, Tc, c, Tmax):
    return -sign(w) * min(Tmax, (Tc if abs(w) > 1e-6 else 0.0) + c * abs(w))


DRONES = {1: (110, 5, 8, 0.65), 2: (160, 7, 5, 0.95), 3: (250, 10, 3.5, 3.0), 4: (650, 30, 2.2, 20)}


def drone_body(C, p):
    d = DRONES.get(p['preset']) or (p['arm'], p['prop'], p['twr'], p['mass'])
    L = d[0] / 1000
    prop = d[1]
    m = d[3]
    pl = p['payload']
    twr = d[2] * m / (m + pl)
    alpha = max(1.0, 0.5 * twr * 9.81 / L)
    tauM = 0.012 * math.pow(prop / 5, 1.3)
    Jb = C.DRONE_U / alpha
    tp = C.DRONE_U * 0.4 * pl / max(0.5, twr * (m + pl))
    return {'L': L, 'prop': prop, 'twr': twr, 'alpha': alpha, 'tauM': tauM, 'Jb': Jb, 'tp': tp}


def drone_gains(p):
    return (0.01 * math.pow(1000, p['p'] / 100) if p['p'] > 0 else 0.0,
            0.01 * math.pow(1000, p['i'] / 100) if p['i'] > 0 else 0.0,
            0.001 * math.pow(1000, p['d'] / 100) if p['d'] > 0 else 0.0)


def mode_torque(C, mid, p, th, w, a, cap, st):
    """Same as modeTorque() in engine.js. Returns (T, limited)."""
    T = 0.0
    limited = False
    if mid == 'free':
        pass
    elif mid == 'setpos':
        Tm = (p['drag'] / 100) * 0.35 * cap
        T = -Tm * math.tanh(w / max(0.4, Tm / C.C_STABLE))
    elif mid == 'drag':
        Tc = (p['grip'] / 100) * cap
        c = cap * math.pow(p['amount'] / 200, 1.5) / C.HONEY_W_REF
        if st is None:
            T = honey_steady(w, Tc, c, cap)
        else:
            T = honey(C, st, 'e', w, C.HONEY_K, Tc, c, cap, C.HONEY_W1_DRAG, C.HONEY_W2_DRAG, C.HONEY_KU_DRAG)
    elif mid == 'nonnewt':
        cb = cap * 0.3 * (p['base'] / 100) / C.HONEY_W_REF
        cj = max(cb, cap * 3 * (p['thick'] / 100) / C.HONEY_W_REF)
        vth = from_rpm(lerp(150, 15, p['shock'] / 100))
        x = math.pow(abs(w) / vth, 4)
        if st is not None:
            st.nx = max(x, (st.nx or 0.0) * math.exp(-C.DT / C.NN_RELAX_S))
            x = st.nx
        c = cb + (cj - cb) * x / (1 + x)
        if st is None:
            T = honey_steady(w, 0.0, c, cap)
        else:
            T = honey(C, st, 'e', w, C.HONEY_K, 0.0, c, cap, C.HONEY_W1_DRAG, C.HONEY_W2_DRAG, C.HONEY_KU_DRAG)
    elif mid == 'spring':
        k = cap / d2r(spring_full_deg(p['stiff'])) if p['stiff'] > 0 else 0.0
        if k > C.K_STABLE:
            k = C.K_STABLE
            limited = True
        P = (p['preload'] / 100) * cap
        pre = P * math.tanh(th / max(d2r(1.5), P / max(C.K_STABLE - k, 0.5)))
        c = min(2 * 0.75 * math.sqrt(k * C.J), C.C_STABLE)
        T = clamp(-k * th - pre, -cap, cap) - c * w
    elif mid == 'pid':
        kp, ki = pid_gains(C, p)
        kd = (p['d'] / 100) * 0.8 * C.C_STABLE
        # v0.2.14 (psionic001: I = 1 % overshoots and takes ages to come back): I builds only near zero,
        # so holding the knob away doesn't wind it up; drains elsewhere and after crossing zero.
        i_term = pid_integrate(C, th, cap, st, kp, ki)
        p_t = -kp * th
        d_t = -kd * w
        T = p_t + i_term + d_t
        if st is not None:
            st.pid = {'p': p_t, 'i': i_term, 'd': d_t}
    elif mid == 'notch':
        s = d2r(p['step'])
        A = (p['depth'] / 100) * cap
        kmax = C.K_STABLE * s / TAU
        if A > kmax:
            A = kmax
            limited = True
        T = -A * math.sin(TAU * th / s) - C.settle_damp(A * TAU / s, w) * w
        detent_click(C, st, p['sharp'], th / s, cap)
        T += pulse_torque(st)
    elif mid == 'switch':
        s = TAU / p['n']
        A = (p['snap'] / 100) * cap
        shape = 2
        kmax = 0.5 * C.K_STABLE * s * math.tanh(shape) / (TAU * shape)   # half: see engine.js
        if A > kmax:
            A = kmax
            limited = True
        T = (-A * math.tanh(shape * math.sin(TAU * th / s)) / math.tanh(shape)
             - C.settle_damp(A * shape * TAU / (s * math.tanh(shape)), w) * w)
        detent_click(C, st, p['sharp'], th / s, cap)
        T += pulse_torque(st)
    elif mid == 'endstop':
        R = d2r(p['range'])
        W = (p['tension'] / 100) * cap
        cu = d2r(p['cushion'])
        if W > 0 and 1.5 * W / cu > C.K_STABLE:
            cu = 1.5 * W / C.K_STABLE
            limited = True
        pen = abs(th) - (R - cu)
        if pen > 0:
            f = min(1.0, (pen / cu) ** 1.5)
            T = -sign(th) * W * f
            if sign(w) == sign(th):
                T -= 0.5 * C.C_STABLE * f * w
            T -= C.settle_damp(1.5 * W / cu, w) * w
            past = abs(th) - R
            if past > 0:
                T -= sign(th) * (cap - W) * min(1.0, past / d2r(10))
    elif mid == 'magnet':
        th -= TAU * math.floor((th + math.pi) / TAU)
        R = d2r(p['range'])
        A = (p['pull'] / 100) * 0.6 * cap
        lam = d2r(p['reach']) / 2
        if A > 0 and A / lam > C.K_STABLE:
            lam = A / C.K_STABLE
            limited = True
        x = clamp(th, -R, R)
        # nearer magnet's pull + a steady push outside the middle deadband (it can't park mid-way); none inside
        ax = abs(x)
        D = min(d2r(p['dead']), 0.8 * R)
        Fmax = C.K_STABLE * d2r(4)      # wall is only K_STABLE stiff: rest at most ~4 deg past the end
        Pf = min(max(0.2 * cap, min(0.05, 0.5 * cap)), 0.5 * Fmax) if A > 0 else 0.0
        if A + Pf > Fmax:
            A = max(0.0, Fmax - Pf)
            limited = True
        xr = max(d2r(1), (Pf + A * math.exp(-(R - D) / lam)) / C.K_STABLE)
        T = sign(x) * (A * math.exp(-(R - ax) / lam) + Pf) * math.tanh((ax - D) / xr) if ax > D else 0.0
        pen = abs(th) - R
        if pen > 0:
            sg = sign(th)
            cu = (A + Pf + cap) / C.K_STABLE
            T -= sg * (A + Pf + cap) * min(1.0, pen / cu) + 0.8 * C.C_STABLE * w
        else:
            T -= 0.4 * C.C_STABLE * math.exp(-(R - abs(x)) / lam) * w
    elif mid == 'ratchet':
        direction = p['dir']
        s = d2r(p['step'])
        K = C.K_STABLE
        turns = st.nut / TAU if st is not None else 0.0
        Tn = min(cap, (p['tension'] / 100) * cap * (1 + (p['build'] / 100) * min(turns / 3, 1)))
        Ac = (p['click'] / 100) * 0.4 * Tn
        if Ac / s > K:
            Ac = K * s
            limited = True
        t_nut = 0.0
        t_click = 0.0
        slid = False
        if st is None:
            if w * direction > 0:
                t_nut = -direction * Tn
            else:
                ph = math.fmod(-direction * th / s, 1.0)
                if ph < 0:
                    ph += 1
                t_click = direction * Ac * ph
        else:
            if st.anchor is None:
                st.anchor = th
                st.tooth = 0
            e = th - st.anchor
            if direction * e > Tn / K:
                na = th - direction * Tn / K
                st.nut += abs(na - st.anchor)
                st.anchor = na
                e = th - na
                slid = True
            d = -direction * e
            if d > 0:
                k = math.floor(d / s)
                if k < st.tooth:
                    st.anchor = th
                    st.tooth = 0
                    e = 0.0
                else:
                    if k > st.tooth and p['sharp'] > 0:
                        pulse_fire(st, p['sharp'], -direction, cap)   # a back-off click
                    st.tooth = k
                    t_click = direction * Ac * (d / s - k)
            else:
                st.tooth = 0
            if direction * e > 0:
                t_nut = -K * e
        T = t_nut + t_click - (0.0 if slid else C.settle_damp(K, w) * w) + pulse_torque(st)
    elif mid == 'texture':
        g = d2r(p['grain'])
        A = (p['rough'] / 100) * 0.6 * cap
        if 2 * A / g > C.K_STABLE:
            A = C.K_STABLE * g / 2
            limited = True
        T = (A * noise(th / g) * math.tanh(abs(w) / 0.3) - 0.02 * cap * math.tanh(w / 0.3)
             - C.settle_damp(2 * A / g, w) * w)
    elif mid in ('flywheel', 'choc', 'drawer'):
        r = p['dia'] / 2000 if mid != 'drawer' else 0.0
        Jv = p['mass'] * C.DRAWER_R * C.DRAWER_R if mid == 'drawer' else 0.5 * p['mass'] * r * r
        if st is None:
            T = -min(cap, 0.8 * C.C_STABLE * abs(w)) * sign(w)
        elif Jv < 2e-5:
            st.wv = w
            T = 0.0
        else:
            if st.wvAngle is None:
                st.wvAngle = th
            cpl = 0.5 * C.C_STABLE
            gap = st.wvAngle - th
            if abs(C.FLY_KC * gap) > cap:
                gap = sign(gap) * cap / C.FLY_KC
                st.wvAngle = th + gap
                limited = True
            Tc = C.FLY_KC * gap + cpl * (st.wv - w)
            if abs(Tc) > cap:
                Tc = sign(Tc) * cap
                limited = True
            ff = C.FLY_FF * math.tanh(st.wv / 0.5) * clamp(3 - abs(Tc) / C.FLY_DEADBAND, 0.0, 1.0)
            dz = sign(Tc) * max(0.0, abs(Tc) - C.FLY_DEADBAND)
            if mid == 'choc':   # axle friction that doesn't shrink with the cap (see engine.js)
                fr = (p['fric'] / 100) * (C.CHOC_FRIC_NM * math.tanh(st.wv / 0.2) + 0.0005 * st.wv)
            else:
                fr = (p['fric'] / 100) * (0.04 * cap * math.tanh(st.wv / 0.5) + 0.0005 * st.wv)
            rv = st.wv - w
            if mid in ('choc', 'drawer'):   # a hand only counts when it brakes the wheel (see engine.js)
                f0 = st.fh or 0.0
                h = clamp(abs(Tc) / C.FLY_DEADBAND - 1, 0.0, 1.0) if (Tc * st.wv > 0 or f0 > C.CHOC_HAND_KEEP) else 0.0
                st.fh = (f0 + (h - f0) * (1 - math.exp(-C.DT / C.CHOC_HAND_RISE_S)) if h > f0
                         else max(h, f0 * math.exp(-C.DT / C.CHOC_HAND_S)))
            else:
                st.fh = max(clamp(abs(Tc) / C.FLY_DEADBAND - 1, 0.0, 1.0), (st.fh or 0.0) * math.exp(-C.DT / C.FLY_HAND_S))
            hand = st.fh
            dmp = (hand * C.FLY_WD * math.sqrt(C.FLY_KC * Jv) * sign(rv) * max(0.0, abs(rv) - C.FLY_WD_DB * (1 - hand))) if rv * st.wv > 0 else 0.0
            Tf = 0.0
            if mid == 'choc':                      # 5 Dec: the rubber flipper (see engine.js)
                S = TAU / max(1, _js_round(p['n']))
                Wf = d2r(C.CHOC_FLIP_DEG)
                u = st.wvAngle - S * _js_round(st.wvAngle / S)
                if st.flipU is not None:      # 5 Dec: a one-sided rubber blade (see engine.js)
                    crossed = abs(u) < Wf and abs(st.flipU) < Wf and (u < 0) != (st.flipU < 0)
                    if not st.flipS:
                        if crossed:
                            st.flipS = -1 if u < 0 else 1
                    elif u * st.flipS < 0:
                        st.flipS = 0
                    elif abs(u) >= Wf:
                        st.flipS = 0
                        if p['click'] > 0:
                            pulse_fire(st, 90, sign(st.wv) or 1, cap)
                            st.pulseA *= p['click'] / 100
                if st.flipS:
                    Tf = (-st.flipS * (p['flip'] / 100) * C.CHOC_FLIP_NM * min(1.0, abs(u) / Wf)
                          * (p['rubber'] / 100 if st.flipS * st.wv < 0 else 1))
                st.flipU = u
            if mid == 'drawer':                    # 6 Dec Soft-Close Drawer (see engine.js)
                Z = d2r(p['zone'])
                c = (p['soft'] / 100) * Jv * C.DRAWER_DAMP
                if -Z < st.wvAngle < 0 and c > 0:
                    Tf = c * C.DRAWER_CREEP - (c * st.wv if st.wv > 0 else 0.0)
            st.wv += C.DT * (-dz - fr - dmp + Tf) / Jv
            st.wvAngle += st.wv * C.DT
            if mid == 'drawer':                    # the runners' stops (see engine.js)
                D = d2r(p['travel'])
                if st.wvAngle > 0:
                    if st.wv > 1.5:
                        pulse_fire(st, 70, 1, cap)
                        st.pulseA *= min(1.0, st.wv / 15)
                    st.wvAngle = 0.0
                    st.wv = min(0.0, st.wv)
                if st.wvAngle < -D:
                    if st.wv < -1.5:
                        pulse_fire(st, 60, -1, cap)
                        st.pulseA *= min(1.0, -st.wv / 10)
                    st.wvAngle = -D
                    st.wv = max(0.0, -0.1 * st.wv)
            T = clamp(Tc + ff, -cap, cap) + (pulse_torque(st) if mid in ('choc', 'drawer') else 0.0)
            if mid == 'drawer':                    # knob-side damper and soak (see engine.js)
                D = d2r(p['travel'])
                Z = d2r(p['zone'])
                if w > 0 and -Z < th < d2r(5):
                    T -= 0.8 * C.C_STABLE * (p['soft'] / 100) * w
                if th < -D:
                    T -= 0.8 * C.C_STABLE * w
    elif mid == 'drone':
        B = drone_body(C, p)
        kp, ki, kd = drone_gains(p)
        Kc = C.DRONE_KC
        if st is None:
            T = -Kc * kp / (Kc + kp) * th
        else:
            if st.db is None:
                st.db = th
                st.dw = w
                st.du = 0.0
                st.di = 0.0
                st.wlast = th
                st.wprev = 0.0
                st.wob = 0
                st.wE = 0.0
            Tcpl = Kc * (th - st.db) + C.DRONE_CD * C.C_STABLE * (w - st.dw)
            if abs(Tcpl) > cap:
                Tcpl = sign(Tcpl) * cap
                limited = True
            N = 4
            h = C.DT / N
            for _ in range(N):
                err = -st.db
                st.di = clamp(st.di + ki * err * h, -C.DRONE_U, C.DRONE_U) if ki > 0 else 0.0
                ucmd = clamp(kp * err - kd * st.dw + st.di, -C.DRONE_U, C.DRONE_U)
                st.du += (ucmd - st.du) * h / B['tauM']
                st.dw += h * (st.du + Tcpl + B['tp'] - 0.002 * st.dw) / B['Jb']
                st.db += st.dw * h
                st.wE += Tcpl * st.dw * h
            if not math.isfinite(st.db) or abs(st.db) > d2r(100):
                st.crash = 'tipped past 100\u00b0'
            sgn = sign(st.dw)
            if sgn and st.wsg and sgn != st.wsg:
                swing = abs(st.db - st.wlast)
                if not (st.wE > 0):
                    st.wob = st.wob + 1 if (swing > d2r(1) and swing >= 0.8 * st.wprev) else 0
                st.wprev = swing
                st.wlast = st.db
                st.wE = 0.0
            if sgn:
                st.wsg = sgn
            if st.wob >= 12 or (st.wob >= 4 and st.wprev > d2r(5)):
                st.crash = 'wobbled out of control (lower P or raise D)'
            st.pid = {'p': -kp * st.db, 'i': st.di, 'd': -kd * st.dw, 'body': st.db, 'u': st.du}
            T = -Tcpl
    elif mid == 'menu':
        sp = d2r(p['step'])
        top = (_js_round(p['n']) - 1) * sp
        A = (p['snap'] / 100) * cap
        shape = 2
        kmax = 0.5 * C.K_STABLE * sp * math.tanh(shape) / (TAU * shape)
        if A > kmax:
            A = kmax
            limited = True
        x = clamp(th, 0.0, top)
        T = (-A * math.tanh(shape * math.sin(TAU * x / sp)) / math.tanh(shape)
             - C.settle_damp(A * shape * TAU / (sp * math.tanh(shape)), w) * w)
        pen = -th if th < 0 else (th - top if th > top else 0.0)
        if pen > 0:
            Kw = (p['wall'] / 100) * C.K_STABLE
            T -= sign(th - x) * min(cap, Kw * pen) + C.settle_damp(Kw, w) * w
        if st is not None:
            st.menuIdx = int(_js_round(x / sp))
            detent_click(C, st, p['sharp'], x / sp, cap)
            T += pulse_torque(st)
    elif mid == 'radio':
        sp = TAU / p['n']
        k0 = int(_js_round(th / sp))
        d = None
        kb = 0
        for k in range(k0 - 1, k0 + 2):
            dk = th - (k + 0.35 * _hash(k * 7.3 + 1.1)) * sp
            if d is None or abs(dk) < abs(d):
                d = dk
                kb = k
        rr = d2r(p['reach'])
        A = (p['lock'] / 100) * 0.6 * cap
        if A * 1.6487 / rr > C.K_STABLE:
            A = C.K_STABLE * rr / 1.6487
            limited = True
        u = d / rr
        T = -A * u * math.exp(0.5 - 0.5 * u * u)
        g = d2r(0.8)
        S = (p['hiss'] / 100) * 0.4 * cap
        if 2 * S / g > C.K_STABLE:
            S = C.K_STABLE * g / 2
            limited = True
        T += (S * (1 - math.exp(-u * u)) * noise(th / g) * math.tanh(abs(w) / 0.3)
              - C.settle_damp(max(A * 1.6487 / rr, 2 * S / g), w) * w)
        if st is not None:
            st.station = kb
    elif mid == 'latch':
        # 6 Dec Push Latch (see engine.js)
        O = d2r(p['out'])
        Pp = d2r(p['push'])
        Lp = d2r(3)
        F = max((p['spring'] / 100) * 0.25 * cap, min(0.06, 0.5 * cap)) if p['spring'] > 0 else 0.0
        Kw = 0.8 * C.K_STABLE
        latched = False
        if st is not None:
            if st.latch is None:
                st.latch = th > -d2r(5)
                st.lArm = True
            st.lT = st.lT + C.DT if ((th < Lp + d2r(4)) if st.latch else (th < -d2r(5))) else 0.0
            if not st.lArm and st.lT >= 0.12:
                st.lArm = True
            if st.lArm and th >= Pp - d2r(1.5):
                st.latch = not st.latch
                st.lArm = False
                if p['click'] > 0:
                    pulse_fire(st, 85, -1, cap)
                    st.pulseA *= p['click'] / 100
            latched = st.latch
        if th > -O and F > 0:
            vmax = max(C.LATCH_VMAX, F / (0.8 * C.C_STABLE))
            comp = clamp((th + O) / (O + Pp), 0.0, 1.0)
            T -= F * (0.35 + 0.65 * comp) * clamp(1 + w / vmax, 0.0, 1.0)
        if latched and th < Lp:
            T += min(cap, Kw * (Lp - th)) - (0.5 * C.C_STABLE * w if w < 0 else 0.0)
        if th > Pp:
            T -= Kw * (th - Pp) + (0.5 * C.C_STABLE * w if w > 0 else 0.0)
        if th < -O:
            T -= 0.3 * C.C_STABLE * w
        if st is not None:
            T += pulse_torque(st)
    elif mid == 'bungee':
        S = d2r(p['slack'])
        F = (p['strength'] / 100) * cap
        L = d2r(p['stretch'])
        if F > 0 and 2 * F / L > C.K_STABLE:
            L = 2 * F / C.K_STABLE
            limited = True
        pen = abs(th) - S
        if pen > 0 and F > 0:
            f = min(1.0, math.pow(pen / L, 2))
            T = -sign(th) * F * f - C.settle_damp(2 * F / L * min(1.0, pen / L), w) * w
    elif mid == 'backlash':
        b = d2r(p['play']) / 2
        Tc = (p['load'] / 100) * cap
        c = 2 * cap * (p['visc'] / 100) / C.HONEY_W_REF      # v0.3.3: linear, twice as strong (see engine.js)
        if st is None:
            T = honey_steady(w, Tc, c, cap)
        else:
            if st.ga is None:
                st.ga = th
            rel = th - st.ga
            if abs(rel) > b:
                sg = sign(rel)
                raw = rel - sg * b
                if not st.gc:                     # v0.3.3 clack (see engine.js)
                    st.gc = 1
                    if abs(w) > C.CLACK_W0:
                        pulse_fire(st, 100, sign(w), cap)
                        st.pulseA = cap * C.CLACK_A * min(1.0, abs(w) / C.CLACK_W1)
                T = honey(C, st, 'e', (raw - (st.e or 0.0)) / C.DT, C.HONEY_K, Tc, c, cap)
                st.ga = th - st.e - sg * b
                T -= C.settle_damp(C.HONEY_K, w) * w
            else:
                st.e = 0.0
                if abs(rel) < 0.5 * b:
                    st.gc = 0
            T += pulse_torque(st)
    elif mid == 'safe':
        sp = TAU / 100
        A = (p['click'] / 100) * min(0.6 * cap, C.K_STABLE * sp / TAU)
        if st is not None and st.safeOpen:
            T = -0.02 * cap * math.tanh(w / 0.3)
        else:
            T = -A * math.sin(TAU * th / sp) - C.settle_damp(A * TAU / sp, w) * w
            if st is not None:
                safe_step(st, p, th / sp, cap)
                T += pulse_torque(st)
    elif mid == 'clock':
        now = st.now if st is not None else 0.0
        deg = d2r(6)
        wt = 0.0
        if p['style'] == 1:
            tgt = deg * now
            wt = deg
        else:
            n = math.floor(now)
            s = min((now - n) / C.TICK_S, 1)
            tgt = deg * (n + s * s * (3 - 2 * s))
            if s < 1:
                wt = deg * 6 * s * (1 - s) / C.TICK_S
            if st is not None:
                if st.clkN is not None and n != st.clkN and p['click'] > 0 and not st.fcatch:
                    pulse_fire(st, 100, 1, cap)
                    st.pulseA *= p['click'] / 100   # 5 Dec: louder, sized to the cap
                st.clkN = n
        # 5 Dec: holds the hand on the right second with up to Power (see engine.js)
        e = wrap_pi(th - tgt)
        F = min((p['power'] / 100) * C.RATED_NM, cap)
        k = F / d2r(C.CLOCK_FULL_DEG)
        if k > C.FOLLOW_K:   # K_STABLE rang at 25 Hz once let go (see engine.js)
            k = C.FOLLOW_K
            limited = True
        c = min(2 * 0.7 * math.sqrt(k * C.J), C.C_STABLE)
        x = th - e                 # 5 Dec: start walk at FOLLOW_RPM (see engine.js)
        if st is not None:
            if st.fx is None:
                st.fx = th
                st.fwalk = True
            if st.fwalk:
                d = wrap_pi(tgt - st.fx)
                lim = from_rpm(C.FOLLOW_RPM) * C.DT
                E = F / k if k > 0 else 0.0
                if abs(d) <= lim:
                    st.fwalk = False
                x = st.fx + clamp(d, -lim, lim)
                x = min(x, th + E) if d > 0 else max(x, th - E)
            st.fx = x
        T = clamp(-k * (th - x) - c * (w - wt), -F, F) + min(F, C.FLY_FF) * math.tanh(wt / 0.1) + pulse_torque(st)
        if st is not None:
            st.fcatch = abs(e) > d2r(3)
            st.ftgt = th - e
            st.flim = C.FOLLOW_RPM
    elif mid == 'metro':
        now = st.now if st is not None else 0.0
        f = p['bpm'] / 60
        ph = now * f
        A = min(d2r(p['swing']), from_rpm(C.METRO_RPM) / (math.pi * f))   # arm top speed (see engine.js)
        tgt = -A * math.cos(math.pi * ph)
        wt = A * math.pi * f * math.sin(math.pi * ph)
        if st is not None:
            n = math.floor(ph)
            if st.beatN is not None and n != st.beatN and p['click'] > 0 and not st.fcatch:
                pulse_fire(st, p['sharp'], -1 if tgt > 0 else 1, cap)   # 5 Dec: sharper end knock (see engine.js)
                st.pulseA *= (p['click'] / 100) * (1 if n % max(1, _js_round(p['beats'])) == 0 else 0.7)
            st.beatN = n
        Tf, limited = follow(C, p, th, tgt, wt, w, cap, st, False)
        T = Tf + pulse_torque(st)
        if st is not None:
            st.ftgt = tgt
            st.flim = max(C.FOLLOW_RPM, 1.8 * to_rpm(A * math.pi * f))
    elif mid == 'pair':
        # v0.4.0: the torque comes from Pair (it needs both knobs)
        T = (st.pairT or 0.0) if st is not None else 0.0
    return T, limited


class Controller:
    def __init__(self, C=None):
        self.C = C or Const()
        self.mode = 'free'
        self.params = {m['id']: defaults(m['params']) for m in SPEC['modes']}
        self.sing = dict(on=False, **defaults(SPEC['singParams']))
        self.capPct = 5
        self.capUnlocked = False
        self.tripRpm = 400
        self.selfRpm = 120
        self.governed = False
        self.time = 0.0
        self.lastSign = 0
        self.reversals = []
        self.oscTime = 0.0
        self.armBlockUntil = 0.0
        self.spinBlock = False
        self.autoOk = False       # 5 Dec: AUTO_START may start without a touch (see engine.js)
        self.notice = ''
        self.noticeUntil = 0.0
        self.state = 'disabled'
        self.stopReason = ''
        self.zero = 0.0
        self.theta = 0.0
        self.prevTheta = None
        self.w = 0.0
        self.wSlow = 0.0
        self.prevWSlow = 0.0
        self.acc = 0.0
        self.ramp = 0.0
        self.touchRef = 0.0
        self.st = State()
        self.singPhase = 0.0
        self.singHz = 0.0
        self.singAmp = 0.0
        self.out = 0.0
        self.outUnits = 0
        self.effT = 0.0
        self.limited = False
        self.atCap = False
        self.capUse = 0.0
        self.copperW = 0.0
        self.spd = None          # v0.2.15 speed mode: {'Kv': N.m per rad/s, 'Ti': s} or None
        self.csv = False         # this cycle: send a target speed (CSV) instead of a torque
        self.vt = 0.0            # target speed, rad/s, app frame
        self.spdD = 0.0          # damping in use in speed mode (N.m per rad/s)
        self.clockOff = 0.0      # v0.5.0 Clock / Metronome: wall-clock seconds minus self.time (set_clock)

    def set_clock(self, sec):
        """v0.5.0: line the Clock up with real time (see engine.js setClock)"""
        self.clockOff = sec - self.time

    def set_speed_loop(self, Kv, Ti=None):
        self.spd = {'Kv': float(Kv), 'Ti': float(Ti or self.C.SPEED_TI)} if Kv else None

    # -- settings ------------------------------------------------------------
    def cap_limit(self):
        C = self.C
        return C.FULL_CAP_PCT if self.capUnlocked else C.HARD_CAP_PCT     # 3 Dec: universal (see engine.js)

    def cap_eff(self):
        return clamp(self.capPct, 0, self.cap_limit())

    def cap_nm(self):
        return self.cap_eff() / 100 * self.C.RATED_NM

    def cap_units(self):
        return int(_js_round(self.cap_eff() * 10))

    def set_cap(self, pct):
        top = self.C.FULL_CAP_PCT if self.capUnlocked else self.C.HARD_CAP_PCT
        self.capPct = int(clamp(_js_round(float(pct)), 0, top))

    def set_cap_unlock(self, on):
        self.capUnlocked = bool(on)
        if not on:
            self.capPct = min(self.capPct, self.C.HARD_CAP_PCT)

    def set_params(self, mid, values):
        if mid in MODE_BY_ID:
            self.params[mid] = sanitize(MODE_BY_ID[mid]['params'], values)

    def set_sing(self, values):
        on = bool(values.get('on', self.sing['on']))
        self.sing = dict(on=on, **sanitize(SPEC['singParams'], {**self.sing, **values}))

    # -- commands --------------------------------------------------------------
    def enable(self):
        if self.state in ('active', 'waiting'):
            return
        self.state = 'waiting'
        self.stopReason = ''
        self.autoOk = True
        self._rearm()
        self._land()                          # 3 Dec: ENABLE lands like a mode change (see engine.js)

    def _land(self):
        """Drop whole turns; a mode with a rest zone goes into it gently (see engine.js _land)"""
        self.st.homeSlow = False
        if self.mode not in ('pair', 'safe') and self.theta is not None and self.zero is not None:
            r = self.theta - self.zero
            band = home_band(self.mode, self.params[self.mode])
            k = _js_round(r / TAU)
            if band is not None:
                bd, bx, bj = None, 0.0, k
                for j in range(int(k) - 8, int(k) + 9):
                    x = r - TAU * j
                    d = band[0] - x if x < band[0] else (x - band[1] if x > band[1] else 0.0)
                    if bd is None or d < bd - 1e-9 or (abs(d - bd) <= 1e-9 and abs(x) < abs(bx)):
                        bd, bx, bj = d, x, j
                k = bj
                self.st.homeLo, self.st.homeHi = band
                self.st.homeSlow = True
            self.zero = self.theta - (r - TAU * k)

    def stop(self, reason=''):
        self.state = 'stopped' if reason else 'disabled'
        self.stopReason = reason
        self.out = 0.0
        self.outUnits = 0
        self.ramp = 0.0

    def set_mode(self, mid):
        if mid not in MODE_BY_ID:
            return
        self.mode = mid
        self.st.nut = 0.0
        self.autoOk = True
        if self.state == 'active':
            self.state = 'waiting'
        if abs(to_rpm(self.w)) > self.C.SWITCH_RPM:
            self.spinBlock = True
            self.notice = 'Mode changed while the knob was spinning: torque stays off until it stops.'
            self.noticeUntil = self.time + 6
        self._rearm()
        # 3 Dec: landing on ANY mode drops whole turns; modes with a rest zone go into it slowly (see engine.js)
        self._land()
        if mid == 'safe':
            self.lock_safe()                  # v0.3.5: a fresh, locked dial under one turn

    def set_zero(self):
        self.zero = self.theta
        self.st.integ = 0.0
        self.st.homeSlow = False

    def reset_i(self):
        self.st.integ = 0.0
        self.st.di = 0.0

    def new_nut(self):
        self.st.nut = 0.0
        self.st.anchor = None

    def lock_safe(self):
        self.st.safeOpen = False
        self.st.safeStage = 0
        self.st.safeBack = 0.0
        self.st.safeU = None
        self.st.safeVis = 0
        self.st.safeVisU = None
        # v0.3.5: drop whole turns so the dial starts under one rotation (see engine.js)
        if isinstance(self.theta, (int, float)) and isinstance(self.zero, (int, float)):
            r = self.theta - self.zero
            self.zero = self.theta - (r - math.floor(r / TAU) * TAU)

    def _rearm(self):
        self.touchRef = self.theta
        self.ramp = 0.0
        self.st.integ = 0.0
        self.st.wv = self.w
        self.st.wvAngle = None
        self.st.fh = 0.0
        self.st.nx = 0.0
        self.singPhase = 0.0
        self.st.anchor = None
        self.st.clickIdx = None
        self.st.clickT = None
        self.st.clickDir = 0
        self.st.pulseQuiet = 0
        self.st.pulseLeft = 0
        self.st.e = 0.0
        self.st.eB = 0.0
        self.st.gc = 0
        self.st.hq = None
        self.st.pE = 0.0
        self.st.pS = 0.0
        self.st.ga = None
        self.st.db = None
        self.st.dw = 0.0
        self.st.du = 0.0
        self.st.di = 0.0
        self.st.crash = False
        self.st.safeU = None
        self.st.wob = 0
        self.st.wsg = 0
        self.st.wlast = 0.0
        self.st.wE = 0.0
        self.st.wprev = 0.0
        self.st.clkN = None
        self.st.beatN = None
        self.st.fx = None
        self.st.fwalk = False
        self.st.flipU = None
        self.st.flipS = 0
        self.st.latch = None
        self.st.lArm = True
        self.st.lT = 0.0

    # -- the 1 kHz cycle -------------------------------------------------------
    def tick(self, counts):
        C = self.C
        th = counts * TAU / C.COUNTS_PER_REV
        if self.prevTheta is None:
            self.prevTheta = th
            self.theta = th
            self.zero = th
            self.touchRef = th
        w_raw = (th - self.prevTheta) / C.DT
        self.prevTheta = th
        self.theta = th
        self.w += lp_a(300, C.DT) * (w_raw - self.w)
        self.wSlow += lp_a(25, C.DT) * (w_raw - self.wSlow)
        acc_raw = (self.wSlow - self.prevWSlow) / C.DT
        self.prevWSlow = self.wSlow
        self.acc += lp_a(15, C.DT) * (acc_raw - self.acc)

        enabled = self.state in ('waiting', 'active')
        if enabled and abs(to_rpm(self.w)) > self.tripRpm:
            self.stop('Overspeed trip at %d rpm' % round(abs(to_rpm(self.w))))

        big = abs(to_rpm(self.w)) > 15
        sgn = sign(self.w) if big else 0
        quiet = self.st.pulseQuiet > 0          # 5 Dec: not the reversals a click pulse just caused
        if quiet:
            self.st.pulseQuiet -= 1
        if sgn and self.lastSign and sgn != self.lastSign and not quiet:
            self.reversals.append(self.time)
        if sgn:
            self.lastSign = sgn
        while self.reversals and self.reversals[0] < self.time - 0.25:
            self.reversals.pop(0)
        if len(self.reversals) >= 3:
            self.oscTime += C.DT
        else:
            self.oscTime = max(0.0, self.oscTime - 2 * C.DT)
        if self.state == 'active' and self.oscTime > 1.5:
            self.oscTime = 0.0
            self.reversals = []
            self.state = 'waiting'
            self.ramp = 0.0
            self.st.integ = 0.0
            self.armBlockUntil = self.time + 0.6
            self.autoOk = False
            self.notice = 'Sustained oscillation: torque cut. Turn the knob to resume.'
            self.noticeUntil = self.time + 6
        if self.state == 'waiting' and self.time < self.armBlockUntil:
            self.touchRef = th
        if self.spinBlock:
            self.touchRef = th
            if abs(to_rpm(self.w)) < 5:
                self.spinBlock = False
        self.time += C.DT
        self.governed = False

        if self.state == 'waiting' and (abs(th - self.touchRef) > d2r(C.TOUCH_DEG) or
                                        (self.autoOk and self.mode in C.AUTO_START and
                                         self.time >= self.armBlockUntil and not self.spinBlock)):
            self.state = 'active'
            self.ramp = 0.0
            self.st.wv = self.w
            self.st.wvAngle = None
            self.st.fh = 0.0

        cap = self.cap_nm()
        T = 0.0
        limited = False
        sing_amp = 0.0
        sing_hz = 0.0
        speed = self.spd is not None and self.mode in C.SPEED_MODES
        self.csv = False
        self.vt = 0.0
        if self.state == 'active' and speed:
            # v0.2.15: the drive's speed loop does the damping (no Sing: there is no torque to add it to)
            self.ramp = 1.0 if self.mode in C.NO_RAMP else min(1.0, self.ramp + C.DT / C.RAMP_S)
            Kv, Ti = self.spd['Kv'], self.spd['Ti']
            lim = min(self.selfRpm, 0.8 * self.tripRpm)
            vt, D = speed_command(C, self.mode, self.params[self.mode], th - self.zero, self.w, cap,
                                  self.st, Kv, self.ramp, lim)
            # No integral to cancel: C01.02 is written at 512.00 ms, which the A6 manual says turns the
            # speed loop's integral action off, so the drive's loop is proportional only.
            vmax = from_rpm(0.8 * self.tripRpm)
            vt = clamp(vt, -vmax, vmax)
            self.csv = True
            self.vt = vt
            self.spdD = D
            self.effT = clamp(Kv * (vt - self.w), -cap, cap)   # roughly what the drive applies
        elif self.state == 'active':
            self.ramp = 1.0 if self.mode in C.NO_RAMP else min(
                1.0, self.ramp + C.DT / (C.FAST_RAMP_S if self.mode in C.FAST_RAMP
                                         else C.AUTO_RAMP_S if self.mode in C.AUTO_START else C.RAMP_S))
            self.st.now = self.time + self.clockOff
            eff, limited = mode_torque(C, self.mode, self.params[self.mode], th - self.zero,
                                       self.w, self.acc, cap, self.st)
            if self.st.homeSlow:                     # 3 Dec: gentle first return to zero (see engine.js)
                x = th - self.zero
                e = x - self.st.homeLo if x < self.st.homeLo else (x - self.st.homeHi if x > self.st.homeHi else 0.0)
                if (e == 0.0) if self.st.homeHi > self.st.homeLo else abs(e) < d2r(C.HOME_HANDOFF_DEG):
                    self.st.homeSlow = False
                else:
                    eff = clamp(C.C_STABLE * (-sign(e) * C.HOME_RPM * TAU / 60 - self.w), -0.3 * cap, 0.3 * cap)
            if self.st.crash:                        # Drone Arm: tipped past 100 degrees
                why = self.st.crash
                self.st.crash = False
                self.st.db = None
                self.st.wob = 0
                self.state = 'waiting'
                self.ramp = 0.0
                eff = 0.0
                self.armBlockUntil = self.time + 0.6
                self.autoOk = False
                self.notice = 'Crashed: the drone ' + why + '. Torque off. Turn the knob to fly again.'
                self.noticeUntil = self.time + 6
            s = self.sing
            if s['on'] and self.mode in SING_MODES and cap > 0:
                if self.mode == 'flywheel':
                    level = abs(self.st.wv) / from_rpm(self.tripRpm)
                else:
                    level = abs(clamp(eff, -cap, cap)) / cap
                st0 = s['start'] / 100
                x = clamp((level - st0) / max(1 - st0, 1e-3), 0, 1)
                if x > 0:
                    sing_hz = lerp(s['lo'], max(s['lo'], s['hi']), x)
                    sing_amp = (s['vol'] / 100) * C.SING_MAX_FRACTION * cap * x
            eff = clamp(eff, -(cap - sing_amp), cap - sing_amp)
            self.effT = eff
            tone = 0.0
            if sing_amp > 0:
                self.singPhase = math.fmod(self.singPhase + TAU * sing_hz * C.DT, TAU)
                sn = math.sin(self.singPhase)
                tone = sing_amp * (math.tanh(4 * sn) / math.tanh(4) if s['wave'] == 1 else sn)
            T = (eff + tone) * self.ramp

            rpm_now = abs(to_rpm(self.w))
            lim = min(self.selfRpm, 0.8 * self.tripRpm)
            if self.mode in ('flywheel', 'choc', 'drawer'):
                lim = max(lim, abs(to_rpm(self.st.wv)) * 1.05)
            # v0.4.0 gearbox: knob A may be driven as fast as a hand on knob B makes it go (see engine.js)
            if self.mode == 'pair' and self.st.pairLim > lim:
                lim = min(self.st.pairLim, 0.8 * self.tripRpm)
            if self.mode in ('magnet', 'switch'):
                lim = min(lim, C.MAGNET_SNAP_RPM)
            if self.mode == 'metro':   # 5 Dec: not the Clock any more (see engine.js)
                lim = min(lim, self.st.flim or C.FOLLOW_RPM)
            if T * self.w > 0 and rpm_now > lim * 0.8:
                k = clamp((lim - rpm_now) / (lim * 0.2), 0, 1)
                if k < 1:
                    self.governed = True
                T *= k
        else:
            self.effT = 0.0
            self.st.wv = self.w
            self.st.wvAngle = None
            self.st.fh = 0.0

        T = clamp(T, -cap, cap)
        units = int(clamp(_js_round(T / C.RATED_NM * 1000), -self.cap_units(), self.cap_units()))
        self.out = units / 1000 * C.RATED_NM
        self.outUnits = units
        self.limited = limited
        self.singAmp = sing_amp
        self.singHz = sing_hz
        self.atCap = cap > 0 and abs(self.effT) >= 0.97 * cap
        self.capUse += (C.DT / 2) * ((1 if self.atCap else 0) - self.capUse)
        I = abs(self.out) / C.KT
        self.copperW += (C.DT / 0.5) * (1.5 * I * I * C.R_PHASE - self.copperW)
        return units

    # -- telemetry for the UI -------------------------------------------------------
    def snapshot(self):
        return {
            'theta': self.theta, 'zero': self.zero, 'w': self.w, 'out': self.out,
            'outUnits': self.outUnits, 'effT': self.effT, 'state': self.state,
            'stopReason': self.stopReason, 'limited': self.limited, 'governed': self.governed,
            'atCap': self.atCap, 'capUse': self.capUse, 'copperW': self.copperW,
            'singHz': self.singHz, 'singAmp': self.singAmp, 'time': self.time,
            'notice': self.notice, 'noticeUntil': self.noticeUntil, 'mode': self.mode,
            'capPct': self.capPct,
            'st': {'integ': self.st.integ, 'wv': self.st.wv, 'wvAngle': self.st.wvAngle,
                   'pid': self.st.pid, 'nut': self.st.nut, 'db': self.st.db, 'crash': self.st.crash,
                   'menuIdx': self.st.menuIdx, 'station': self.st.station, 'safeStage': self.st.safeStage,
                   'safeOpen': self.st.safeOpen, 'safeRun': self.st.safeRun, 'safeDir': self.st.safeDir,
                   'safeVis': self.st.safeVis, 'ga': self.st.ga, 'ftgt': self.st.ftgt, 'flipS': self.st.flipS},
        }


def home_band(mid, p):
    """3 Dec: the rest zone [lo, hi] (rad from zero) a mode settles the knob into, or None (see engine.js homeBand)"""
    if mid in ('spring', 'pid'):
        return (0.0, 0.0)
    if mid == 'endstop':
        R = d2r(max(0, p['range'] - p['cushion']))   # inside the cushion
        return (-R, R)
    if mid == 'magnet':
        R = d2r(p['range'])   # past an end, the wall
        return (-R, R)
    if mid == 'bungee':
        S = d2r(p['slack'])
        return (-S, S)
    if mid == 'menu':
        return (0.0, (_js_round(p['n']) - 1) * d2r(p['step']))
    return None


def _js_round(x):
    """JavaScript Math.round (halves round up), unlike Python's banker's rounding."""
    return math.floor(x + 0.5)


class SimMotor:
    """Port of SimMotor in engine.js: the fake drive used for testing the live pipeline."""

    def __init__(self, C):
        self.C = C
        self.theta = 0.0
        self.w = 0.0
        self.tauAct = 0.0
        self.hand = {'held': False, 'target': 0.0, 'targetW': 0.0, 'torque': 0.0}
        self.MAX_HAND = 2.5
        self.set_grip(2)
        self.q = []
        self.vInt = 0.0
        self.wMeas = 0.0

    def delay(self, tau):
        """Call once per control cycle: the torque the drive applies now (measured 18 Nov: ~4 ms late)."""
        self.q.append(tau)
        return self.q.pop(0) if len(self.q) > self.C.SIM_DELAY_TICKS else 0.0

    def set_grip(self, k):
        self.K_HAND = k
        self.C_HAND = 2 * 0.3 * math.sqrt(k * self.C.J)

    def step(self, dt, tau_cmd):
        C = self.C
        self.tauAct += lp_a(C.TORQUE_FILTER_HZ, dt) * (tau_cmd - self.tauAct)
        Th = 0.0
        if self.hand['held']:
            Th = clamp(self.K_HAND * (self.hand['target'] - self.theta)
                       + self.C_HAND * (self.hand['targetW'] - self.w), -self.MAX_HAND, self.MAX_HAND)
        self.hand['torque'] = Th
        # Stick-slip friction (v0.2.14): the bench knob comes to rest 2.8 deg short of zero with
        # 0.04 N.m still commanded (psionic001's PID recordings, 18 Nov), so it sticks below ~0.045 N.m.
        Tn = self.tauAct + Th
        if self.w == 0.0:
            if abs(Tn) <= self.F_STATIC:
                return
            self.w = dt * (Tn - self.F_KINETIC * sign(Tn)) / C.J
        else:
            w0 = self.w
            self.w += dt * (Tn - self.F_KINETIC * sign(w0) - 1e-4 * w0) / C.J
            if sign(self.w) != sign(w0) and abs(Tn) <= self.F_STATIC:
                self.w = 0.0
        self.theta += self.w * dt

    F_STATIC = 0.045    # N.m, measured 18 Nov (see step)
    F_KINETIC = 0.03

    def step_csv(self, dt, vt, Kv, Ti, cap):
        """The drive's own speed loop (v0.2.15): PI on speed, run inside the drive many times per
        millisecond, then the same torque filter and limit as torque mode."""
        self.wMeas += lp_a(2000, dt) * (self.w - self.wMeas)
        e = vt - self.wMeas
        # Ti at 0.512 s (512.00 ms) means no integral action (A6 manual, C01.02)
        self.vInt = 0.0 if Ti >= self.C.SPEED_TI - 1e-9 else clamp(self.vInt + e * dt, -cap * Ti / Kv, cap * Ti / Kv)
        self.step(dt, clamp(Kv * (e + self.vInt / Ti), -cap, cap))

    def csv_reset(self):
        self.vInt = 0.0
        self.wMeas = self.w

    def counts(self):
        return _js_round(self.theta / TAU * self.C.COUNTS_PER_REV)


# =============================================================================================
# v0.4.0 Two knob demo: port of Pair in engine.js (see the comments there). Must stay in step with it.
PAIR_KMAX = 1.2
PAIR_DFRAC = 0.2
KEY_IN, KEY_OUT, KEY_RESET = 0.85, 0.6, 0.3
KEY_MIN_NM = 0.06                  # the bench knob sticks below ~0.045 N.m
KEY_BACK_DEG = 3
FAIL_S, FAIL_HZ = 0.4, 60
PAIR_FC, PAIR_FC_W = 0.02, 2.0                    # gearbox friction help for knob A (see engine.js)
PAIR_VFF = 0.6                                     # gearbox speed matching for knob A (see engine.js)
PAIR_TOP = 0.6                                     # 5 Dec: gear top speed at A, x the trip (see engine.js)
PAIR_LIM_X = 1.15
PAIR_TOP_D = 1.0
PAIR_LEAD_DEG = 1
TUG_SLIP, TUG_PAUSE_S = 90, 1.5
SURG_HIST, SURG_SLIP = 256, 90
SAFE2_HOLD_S, SAFE2_OPEN_S = 0.6, 5
TUG_HCAP_MAX = 0.75                                # tug handicap: at most a 4:1 lighter gear (see engine.js)
SURG_NOTCH_DEG = 6
SURG_ZONE_DEG = 50
SAFE2_CLICK_SHARP = 20
SAFE2_CLICK_A = 0.5
SAFE2_GEAR_SLIP, SAFE2_GEAR_STIFF = 10, 40


def fric_assist(T, w):
    return clamp(abs(w) / PAIR_FC_W, 0, 1) * PAIR_FC * sign(w)


def _en(s):
    return s in ('waiting', 'active')


def key_torque(C, x, w, p, cap, held, failed):
    K0 = d2r(p['key'])
    xin = KEY_IN * K0
    base = (p['spring'] / 100) * 0.6 * cap
    if held and not failed:
        T = 0.3 * base
    else:
        want = base * (1.0 if failed else (0.35 + 0.65 * clamp(x / xin, 0, 1)))
        T = -min(0.9 * cap, max(KEY_MIN_NM, want))     # never weaker than stiction (see engine.js)
    if x > K0:
        T -= C.K_STABLE * (x - K0)
    back = -d2r(KEY_BACK_DEG)
    if x < back:
        T += C.K_STABLE * (back - x)
    T -= 0.3 * C.C_STABLE * w
    return clamp(T, -cap, cap)


# ---------------------------------------------------------------------------
# v0.6.0 Games (5 Dec): the feel the screen's game asks each knob for (see engine.js gameTorque)
GAME_ZERO = dict(k=0.0, x0=0.0, v0=0.0, c=0.0, f=0.0, lo=None, hi=None, wk=0.8, bias=0.0, det=0, detA=0.0, detS=0.0,
                 tap=0.0, tapA=0.0, tapS=80.0, tapD=1, bz=0.0, bzA=0.0, bzHz=60.0, bzMs=0.0, rum=0.0, rumHz=60.0)


def _fin(v, d):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or v != v or v in (float('inf'), float('-inf')):
        return d
    return float(v)


def game_sanitize(m, old=None):
    o = dict(old if old is not None else GAME_ZERO)
    if not isinstance(m, dict):
        return o

    def n(k, lo, hi):
        if k in m:
            o[k] = clamp(_fin(m[k], o[k]), lo, hi)
    n('k', 0, 20); n('x0', -1e4, 1e4); n('v0', -50, 50); n('c', 0, 1); n('f', 0, 1); n('wk', 0, 1); n('bias', -0.6, 0.6)
    n('det', 0, 360); o['det'] = _js_round(o['det']); n('detA', 0, 1); n('detS', 0, 100)
    n('tap', -1e9, 1e9); n('tapA', 0, 1); n('tapS', 0, 100); n('tapD', -1, 1); o['tapD'] = -1 if o['tapD'] < 0 else 1
    n('bz', -1e9, 1e9); n('bzA', 0, 0.3); n('bzHz', 20, 200); n('bzMs', 0, 600)
    n('rum', 0, 1); n('rumHz', 30, Const.SING_MAX_HZ)
    for k in ('lo', 'hi'):
        if k in m:
            o[k] = None if m[k] is None else clamp(_fin(m[k], 0.0), -1e4, 1e4)
    return o


def game_torque(C, g, gs, th, w, cap, st, t, live):
    T = 0.0
    K = g['k'] * cap
    if K > 0.8 * C.K_STABLE:
        K = 0.8 * C.K_STABLE
    if K > 0:
        T -= K * (th - g['x0'])
    if g['c'] > 0:
        T -= g['c'] * C.C_STABLE * (w - g['v0'])
    if g['f'] > 0:
        # (5 Dec, games study) drag slope at standstill kept under 0.8 x C_STABLE (see engine.js)
        T -= g['f'] * cap * math.tanh(w / max(0.3, g['f'] * cap / (0.8 * C.C_STABLE)))
    kw = g['wk'] * C.K_STABLE
    if g['hi'] is not None and th > g['hi']:
        T -= kw * (th - g['hi']) + 0.3 * C.C_STABLE * w
    if g['lo'] is not None and th < g['lo']:
        T -= kw * (th - g['lo']) + 0.3 * C.C_STABLE * w
    T += g['bias'] * cap
    if g['det'] > 0:
        s = TAU / g['det']
        A = min(g['detA'] * cap, max(0.0, C.K_STABLE - max(0.0, K)) * s / TAU)
        T += -A * math.sin(TAU * th / s) - C.settle_damp(A * TAU / s, w) * w
        if live and g['detS'] > 0:
            detent_click(C, st, g['detS'], th / s, cap)
    if g['tap'] != gs['tap']:
        if gs['tap'] is not None and live and g['tapA'] > 0:
            pulse_fire(st, g['tapS'], g['tapD'], cap)
            st.pulseA *= g['tapA']
        gs['tap'] = g['tap']
    if g['bz'] != gs['bz']:
        if gs['bz'] is not None and live:
            gs['bzT0'] = t
            gs['bzEnd'] = t + g['bzMs'] / 1000
        gs['bz'] = g['bz']
    if live and t < gs['bzEnd']:
        T += g['bzA'] * cap * math.sin(TAU * g['bzHz'] * (t - gs['bzT0']))
    if live and g['rum'] > 0:
        # (5 Dec, games study) bounded so a free knob swings under ~10 rpm (see engine.js)
        T += min(g['rum'] * C.SING_MAX_FRACTION * cap, C.J * TAU * g['rumHz'] * 1.05) * math.sin(TAU * g['rumHz'] * t)
    return clamp(T, -cap, cap) + pulse_torque(st)


class PairState:
    def __init__(self):
        self.off = 0.0
        self.phase = 'reset'
        self.inA = False
        self.inB = False
        self.tA = 0.0
        self.tB = 0.0
        self.failT = -99.0
        self.launchT = -99.0
        self.dt = 0.0
        self.launches = 0
        self.fails = 0
        self.err = 0.0
        self.g = None
        self.free = False
        self.tug, self.r0A, self.r0B, self.rope = 'play', 0.0, 0.0, 0.0
        self.winsA, self.winsB, self.winner, self.wonT = 0, 0, '', -99.0
        self.hA = self.hB = None
        self.hi = 0
        self.sp, self.holdT, self.openT, self.opens, self.scrambles = 'A', 0.0, -99.0, 0, 0
        self.iA = self.iB = None
        self.rearm = False
        self.gA, self.gB = game_sanitize(None), game_sanitize(None)          # v0.6.0 Games: each knob's feel
        self.gsA = dict(tap=None, bz=None, bzT0=0.0, bzEnd=-1.0)
        self.gsB = dict(tap=None, bz=None, bzT0=0.0, bzEnd=-1.0)


class Pair:
    def __init__(self, a, b):
        self.a, self.b = a, b
        self.ps = PairState()
        self.prevA, self.prevB = a.state, b.state

    def copy_settings(self):
        a, b = self.a, self.b
        b.capUnlocked, b.capPct, b.tripRpm, b.selfRpm = a.capUnlocked, a.capPct, a.tripRpm, a.selfRpm
        b.params['pair'] = a.params['pair']
        bm = 'pair' if a.mode == 'pair' else 'free'     # a one-knob mode runs on knob A only (see engine.js)
        if b.mode != bm:
            b.set_mode(bm)

    def set_zero(self):
        """ZERO BOTH, second press: both zeros where the knobs are now, and lock again (see engine.js)."""
        self.a.set_zero()
        self.b.set_zero()
        ps = self.ps
        ps.off, ps.phase, ps.free, ps.g, ps.err = 0.0, 'reset', False, None, 0.0
        ps.tug, ps.r0A, ps.r0B, ps.rope, ps.hA, ps.sp, ps.holdT = 'play', 0.0, 0.0, 0.0, None, 'A', self.a.time
        ps.rearm = False

    def set_free(self, on):
        self.ps.free = bool(on)

    def set_game(self, m):
        """v0.6.0 Games: the screen's new feel for knob A and/or B (see engine.js setGame)"""
        ps = self.ps
        if not isinstance(m, dict):
            return
        if m.get('reset'):
            ps.gA, ps.gB = game_sanitize(None), game_sanitize(None)
        if isinstance(m.get('A'), dict):
            ps.gA = game_sanitize(m['A'], ps.gA)
        if isinstance(m.get('B'), dict):
            ps.gB = game_sanitize(m['B'], ps.gB)

    def _link(self, thA, thB, g, slip_deg, stiff, live, capA, capB):
        a, b, ps = self.a, self.b, self.ps
        C = a.C
        if not live or ps.g != g:
            ps.off = thB - g * thA - (ps.err if (live and ps.g is not None) else 0.0)
        ps.g = g if live else None
        e = thB - g * thA - ps.off
        slip = d2r(slip_deg)
        if e > slip:
            ps.off += e - slip
            e = slip
        elif e < -slip:
            ps.off += e + slip
            e = -slip
        K = PAIR_KMAX * stiff / 100
        D = PAIR_DFRAC * C.C_STABLE
        TB = clamp(-(K * e + D * (b.w - g * a.w)), -capB, capB)
        TA = clamp(-g * TB, -capA, capA)
        ps.err = e
        return TA, TB

    def _sync(self):
        a, b = self.a, self.b
        for x, y, px, nx in ((a, b, self.prevA, 'A'), (b, a, self.prevB, 'B')):
            if not _en(px) and _en(x.state) and not _en(y.state):
                y.enable()
            if _en(px) and not _en(x.state) and _en(y.state):
                y.stop(('Knob %s: %s' % (nx, x.stopReason)) if x.stopReason else '')
        self.prevA, self.prevB = a.state, b.state

    def tick(self, counts_a, counts_b):
        a, b, ps = self.a, self.b, self.ps
        p = a.params['pair']
        self.copy_settings()
        self._sync()
        cpr = a.C.COUNTS_PER_REV
        thA = 0.0 if a.prevTheta is None else counts_a * TAU / cpr - a.zero
        thB = 0.0 if b.prevTheta is None else counts_b * TAU / cpr - b.zero
        capA, capB = a.cap_nm(), b.cap_nm()
        live = a.state == 'active' and b.state == 'active'
        C = a.C
        a.st.pairLim = 0.0
        b.st.pairLim = 0.0
        t = a.time
        TA = TB = 0.0
        if ps.free or a.mode != 'pair':
            ps.g, ps.err = None, 0.0
        elif p['kind'] == 0:
            g = (-1 if p['reverse'] else 1) / max(1, p['ratio'])
            TA, TB = self._link(thA, thB, g, p['slip'], p['stiff'], live, capA, capB)
            if p['ratio'] > 1:
                # 5 Dec: gear top speed, and help only while B really leads (see engine.js)
                top = from_rpm(PAIR_TOP * a.tripRpm)
                sb = (b.w > 0) - (b.w < 0)
                b_leads = ps.err * sb > d2r(PAIR_LEAD_DEG)
                vA = clamp(b.w / g, -top, top)
                lead = PAIR_VFF * C.C_STABLE * (vA - a.w) if b_leads and vA * (vA - a.w) > 0 else 0.0
                TA = clamp(TA + (fric_assist(TA, a.w) if b_leads else 0.0) + lead, -capA, capA)
                a.st.pairLim = min(abs(to_rpm(b.w)) * max(1, p['ratio']) * PAIR_LIM_X, PAIR_TOP * a.tripRpm)
                over = abs(b.w) - top * abs(g)
                if over > 0:
                    TB = clamp(TB - PAIR_TOP_D * C.C_STABLE * over * sb, -capB, capB)
        elif p['kind'] == 2:
            # tug of war / handshake, with handicap (see engine.js)
            h = clamp(p['hcap'] / 100, 0, TUG_HCAP_MAX)
            sA = 1 if p['hfor'] else 1 - h
            sB = 1 - h if p['hfor'] else 1
            shake = p['tmode'] == 1
            if not live or (ps.tug == 'won' and (shake or t - ps.wonT > TUG_PAUSE_S)):
                ps.tug, ps.r0A, ps.r0B, ps.g = 'play', thA, thB, None
            ps.rope = (sA * (thA - ps.r0A) - sB * (thB - ps.r0B)) / 2
            if ps.tug == 'play':
                x = sA * thA + sB * thB
                key = sA + 2 * sB
                if not live or ps.g != key:
                    ps.off = x - (ps.err if (live and ps.g is not None) else 0.0)
                ps.g = key if live else None
                e = x - ps.off
                slip = d2r(TUG_SLIP)
                if e > slip:
                    ps.off += e - slip
                    e = slip
                elif e < -slip:
                    ps.off += e + slip
                    e = -slip
                F = -(PAIR_KMAX * p['stiff'] / 100 * e + PAIR_DFRAC * C.C_STABLE * (sA * a.w + sB * b.w))
                TA, TB = clamp(sA * F, -capA, capA), clamp(sB * F, -capB, capB)
                ps.err = e
                if h > 0:
                    if p['hfor']:
                        b.st.pairLim = abs(to_rpm(a.w)) / sB * 1.15
                    else:
                        a.st.pairLim = abs(to_rpm(b.w)) / sA * 1.15
                if live and not shake and abs(ps.rope) >= d2r(p['line']):
                    ps.tug, ps.wonT, ps.winner = 'won', t, ('A' if ps.rope > 0 else 'B')
                    if ps.rope > 0:
                        ps.winsA += 1
                    else:
                        ps.winsB += 1
            else:
                ps.g, ps.err = None, 0.0
                buzz = 0.15 * math.sin(TAU * FAIL_HZ * (t - ps.wonT)) if t - ps.wonT < FAIL_S else 0.0
                TA = buzz * capA if ps.winner == 'B' else 0.0
                TB = buzz * capB if ps.winner == 'A' else 0.0
        elif p['kind'] == 3:
            ps.g = None
            N = SURG_HIST
            d = min(N - 1, max(0, int(_js_round(p['delay']))))
            if ps.hA is None or not live:
                ps.hA, ps.hB, ps.hi, ps.off = [thA] * N, [thB] * N, 0, thB - thA
            ps.hi = (ps.hi + 1) % N
            ps.hA[ps.hi], ps.hB[ps.hi] = thA, thB
            j = (ps.hi - d + N) % N
            aD, bD = ps.hA[j], ps.hB[j]
            eB = thB - aD - ps.off
            slip = d2r(SURG_SLIP)
            if eB > slip:
                ps.off += eB - slip
                eB = slip
            elif eB < -slip:
                ps.off += eB + slip
                eB = -slip
            eA = thA - (bD - ps.off)
            K = PAIR_KMAX * p['stiff'] / 100
            Dl = PAIR_DFRAC * C.C_STABLE
            TB = -K * eB - Dl * b.w
            TA = -K * eA - Dl * a.w
            W = d2r(p['wall'])
            if p['obst'] == 2:
                wn, u = d2r(SURG_NOTCH_DEG), thB - W
                if abs(u) < wn:
                    TB -= min(0.5 * capB, 0.25 * C.K_STABLE * wn) * math.sin(math.pi * u / wn) + 0.3 * C.C_STABLE * b.w
            else:                                  # 5 Dec: solid from both sides (see engine.js)
                lo = W + d2r(SURG_ZONE_DEG) - TAU
                kw = (0.08 if p['obst'] else 0.8) * C.K_STABLE
                if thB > W:
                    TB -= kw * (thB - W) + 0.3 * C.C_STABLE * b.w
                elif thB < lo:
                    TB -= kw * (thB - lo) + 0.3 * C.C_STABLE * b.w
            TA, TB = clamp(TA, -capA, capA), clamp(TB, -capB, capB)
            ps.err = eB
        elif p['kind'] == 5:                 # v0.6.0 Games (see engine.js)
            ps.g, ps.err = None, 0.0
            TA = game_torque(C, ps.gA, ps.gsA, thA, a.w, capA, a.st, t, live)
            TB = game_torque(C, ps.gB, ps.gsB, thB, b.w, capB, b.st, t, live)
        elif p['kind'] == 4:
            geared = bool(p['geared']) and ps.sp != 'open'
            if not geared:
                ps.g, ps.err = None, 0.0
            sp = TAU / 100

            def num(th):
                return ((int(_js_round(th / sp)) % 100) + 100) % 100
            nA, nB = num(thA), num(thB)
            if live and ps.iA is not None and nA != ps.iA and nA == p['nA']:
                pulse_fire(a.st, 90, sign(a.w) or 1, capA)
            if live and ps.iB is not None and nB != ps.iB and nB == p['nB']:
                pulse_fire(b.st, 90, sign(b.w) or 1, capB)
            ps.iA, ps.iB = nA, nB

            def still(w):
                return abs(w) < d2r(10)

            def held(ok):
                if not ok:
                    ps.holdT = t
                    return False
                return t - ps.holdT >= SAFE2_HOLD_S
            if not live:
                ps.sp, ps.holdT = 'A', t
            elif ps.sp == 'A':
                if ps.rearm and nA != p['nA']:
                    ps.rearm = False
                if held(not ps.rearm and nA == p['nA'] and still(a.w)):
                    ps.sp, ps.holdT = 'B', t
                    pulse_fire(a.st, 100, 1, capA)
            elif ps.sp == 'B':
                if nA != p['nA']:
                    ps.sp, ps.holdT = 'A', t
                    ps.scrambles += 1
                elif held(nB == p['nB'] and still(b.w)):
                    ps.sp, ps.openT = 'open', t
                    ps.opens += 1
                    pulse_fire(b.st, 100, 1, capB)
            elif ps.sp == 'open' and t - ps.openT > SAFE2_OPEN_S:
                ps.sp, ps.holdT, ps.rearm = 'A', t, True
            if ps.sp == 'open':
                TA = -0.02 * capA * math.tanh(a.w / 0.3)
                TB = -0.02 * capB * math.tanh(b.w / 0.3)
            else:
                def amp(cap):
                    return (p['click'] / 100) * min(0.6 * cap, C.K_STABLE * sp / TAU)
                AA, AB = amp(capA), amp(capB)
                TA = -AA * math.sin(TAU * thA / sp) - C.settle_damp(AA * TAU / sp, a.w) * a.w
                TB = -AB * math.sin(TAU * thB / sp) - C.settle_damp(AB * TAU / sp, b.w) * b.w
                if live:                           # 5 Dec: soft click on every number (see engine.js)
                    for s, th, cap in ((a.st, thA, capA), (b.st, thB, capB)):
                        if s.pulseLeft > 0:
                            continue
                        i0 = s.clickIdx
                        detent_click(C, s, SAFE2_CLICK_SHARP, th / sp, cap)
                        if i0 is not None and s.clickIdx != i0:
                            s.pulseA *= (p['click'] / 100) * SAFE2_CLICK_A
            if geared:
                gA, gB = self._link(thA, thB, 1, SAFE2_GEAR_SLIP, SAFE2_GEAR_STIFF, live, capA, capB)
                TA, TB = clamp(TA + gA, -capA, capA), clamp(TB + gB, -capB, capB)
            TA += pulse_torque(a.st)
            TB += pulse_torque(b.st)
        else:
            ps.g = None
            ps.err = 0.0
            K0 = d2r(p['key'])

            def in_now(x):
                return x >= KEY_IN * K0

            def out_now(x):
                return x < KEY_OUT * K0
            if not live:
                ps.phase = 'reset'
                ps.inA = ps.inB = False
            else:
                if ps.phase == 'reset' and thA < KEY_RESET * K0 and thB < KEY_RESET * K0:
                    ps.phase = 'ready'
                if ps.phase == 'ready':
                    if not ps.inA and in_now(thA):
                        ps.inA, ps.tA = True, t
                        pulse_fire(a.st, 70, 1, capA)
                    if not ps.inB and in_now(thB):
                        ps.inB, ps.tB = True, t
                        pulse_fire(b.st, 70, 1, capB)
                    if ps.inA and out_now(thA):
                        ps.inA = False
                    if ps.inB and out_now(thB):
                        ps.inB = False
                    if ps.inA and ps.inB:
                        ps.dt = abs(ps.tA - ps.tB)
                        if ps.dt <= p['window'] + 1e-9:
                            ps.phase, ps.launchT = 'launch', t
                            ps.launches += 1
                        else:
                            ps.phase, ps.failT = 'fail', t
                            ps.fails += 1
                    elif (ps.inA and t - ps.tA > p['window']) or (ps.inB and t - ps.tB > p['window']):
                        ps.dt, ps.phase, ps.failT = -1.0, 'fail', t
                        ps.fails += 1
                elif ps.phase == 'launch':
                    if out_now(thA) or out_now(thB):
                        ps.phase = 'reset'
                        ps.inA = ps.inB = False
                elif ps.phase == 'fail':
                    ps.inA = ps.inB = False
                    if t - ps.failT > FAIL_S:
                        ps.phase = 'reset'
            failed = ps.phase in ('fail', 'reset')
            heldA = ps.inA or ps.phase == 'launch'
            heldB = ps.inB or ps.phase == 'launch'
            TA = key_torque(C, thA, a.w, p, capA, heldA, failed)
            TB = key_torque(C, thB, b.w, p, capB, heldB, failed)
            buzz = 0.15 * math.sin(TAU * FAIL_HZ * (t - ps.failT)) if ps.phase == 'fail' else 0.0
            TA += buzz * capA + pulse_torque(a.st)
            TB += buzz * capB + pulse_torque(b.st)
        a.st.pairT, b.st.pairT = TA, TB
        uA = a.tick(counts_a)
        uB = b.tick(counts_b)
        if a.state == 'active' and b.state == 'waiting':
            self._couple(a, b)
        elif b.state == 'active' and a.state == 'waiting':
            self._couple(b, a)
        self._sync()
        return uA, uB

    @staticmethod
    def _couple(on, off):
        if off.time < off.armBlockUntil or off.spinBlock or off.st.crash:
            on.state = 'waiting'
            on.ramp = 0.0
            on.armBlockUntil = on.time + 0.6
            on.notice = off.notice or 'The other knob stopped: torque cut. Turn a knob to resume.'
            on.noticeUntil = on.time + 6
        else:
            off.state = 'active'
            off.ramp = 0.0
            off.touchRef = off.theta

    def snapshot(self):
        ps = self.ps
        return {'phase': ps.phase, 'inA': ps.inA, 'inB': ps.inB, 'tA': ps.tA, 'tB': ps.tB, 'dt': ps.dt, 'launches': ps.launches,
                'fails': ps.fails, 'err': ps.err, 'failT': ps.failT, 'launchT': ps.launchT,
                'free': ps.free, 'tug': ps.tug, 'rope': ps.rope, 'winsA': ps.winsA, 'winsB': ps.winsB,
                'winner': ps.winner, 'wonT': ps.wonT, 'sp': ps.sp, 'holdT': ps.holdT, 'openT': ps.openT,
                'opens': ps.opens, 'scrambles': ps.scrambles, 'iA': ps.iA, 'iB': ps.iB, 'rearm': ps.rearm}
