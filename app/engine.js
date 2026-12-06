'use strict';
/*
  Haptic Knob Lab - engine
  ------------------------
  Controller : the maths and safety rules that will later run against the real
               A6-EC drive (Cyclic Synchronous Torque, 6060h = 10, 6071h target torque).
  SimMotor   : a stand-in for the A6M80-750 motor + drive, used until the live link exists.

  Torque units sent to the drive are 0.1 % of RATED torque (6071h / 6072h).
*/

const HK = (() => {
  const TAU = Math.PI * 2;

  const C = {
    // ---- HARD SAFETY CEILING -------------------------------------------------
    // % of RATED torque (2.39 N·m). 50 % = ~1.2 N·m = ~14 % of the motor's peak.
    // The cap slider can never exceed this. Raising it needs a code change and rebuild.
    HARD_CAP_PCT: 50,
    // v0.3.6 (psionic001 21 Nov: "give me 100 % power so I can see what's possible"): an unlock on the Safety panel
    // raises the ceiling to 100 % of rated torque, but only for these modes. The rest buzz, rumble or over-click
    // above 50 % in the simulator (4 ms loop delay), so they stay at 50 % even when unlocked.
    FULL_CAP_PCT: 100,
    FULL_CAP_MODES: ['free', 'endstop', 'flywheel', 'choc', 'magnet', 'ratchet', 'switch', 'texture', 'menu', 'bungee', 'safe', 'pid', 'drone'],
    // ---------------------------------------------------------------------------
    RATED_NM: 2.39,
    PEAK_NM: 8.36,
    KT: 0.52,                 // N·m per amp (datasheet)
    R_PHASE: 0.47,            // ohm (datasheet)
    LOOP_HZ: 1000,
    COUNTS_PER_REV: 131072,   // 17-bit encoder
    J_ROTOR: 1.77e-4,         // kg·m² (datasheet)
    J_KNOB: 0.36e-4,          // ~80 g, Ø60 mm printed knob (estimate)
    TORQUE_FILTER_HZ: 112,    // bench drive C01.03 (simulator only)
    HOME_RPM: 30,             // 3 Dec: Spring / Learn PID, first return to zero after a mode change: slowly
    HOME_HANDOFF_DEG: 10,     //   ... driven at HOME_RPM until this close, then the normal spring finishes
    MAGNET_SNAP_RPM: 40,      // Magnet Ends: the pull never drives the knob faster than this (fast impacts on the wall oscillated)
    SIM_DELAY_TICKS: 3,       // extra cycles before the drive acts; with the filter ~4 ms, as measured 18 Nov
    TOUCH_DEG: 1.0,           // shaft must be turned this far by hand before any torque (psionic001 18 Nov: keep)
    RAMP_S: 0.5,              // Spring / PID / Magnet / Flywheel fade in over this long after touch / mode change
                              // (0.1 s let a released wound spring reach 167 rpm, past the 150 rpm first-run trip).
                              // Detent and drag modes start faster (psionic001, 18 Nov: first 90-270 deg had no notches)
    SPEED_MODES: ['drag', 'nonnewt', 'pid'],   // v0.2.15: can use the drive's own speed loop (CSV)
    SPEED_TI: 0.512,                           // s, C01.02 at its maximum (51200 x 0.01 ms)
    NO_RAMP: ['drag', 'nonnewt', 'setpos', 'backlash'],   // only ever resist motion: full strength at once
    FAST_RAMP: ['notch', 'switch', 'texture', 'ratchet', 'endstop', 'menu', 'radio', 'safe'],   // move it a fraction of a step at most: 20 ms
    FAST_RAMP_S: 0.02,
    LATCH_VMAX: 6.3,          // 6 Dec Push Latch: the ejector spring fades out by this outward speed (rad/s, 60 rpm)...
    DRAWER_R: 0.02,           // 6 Dec Soft-Close Drawer: m of drawer travel per radian of knob (720° = 250 mm); light enough that a
                              // 15 % cap can follow a hand's shove (heavier, the coupling slipped and the drawer never rolled)
    DRAWER_DAMP: 60,          // ...soft-close damper at 100 %, per second (x the drawer's inertia): ~17 ms time constant
    DRAWER_CREEP: 1.0,        // ...the spring draws it shut at about this speed (rad/s, ~10 rpm)
    CHOC_FLIP_NM: 0.6,        // 5 Dec Chocolate Wheel: the rubber flipper's peak push on a peg at 100 % stiffness...
    CHOC_FLIP_DEG: 7,         // ...over this much wheel turn either side of the flipper
    CHOC_FRIC_NM: 0.05,       // ...axle friction at 100 %
    CHOC_HAND_RISE_S: 0.02, CHOC_HAND_S: 0.3, CHOC_HAND_KEEP: 0.3,   // ...and how it feels a hand (Flywheel: FLY_HAND_S)
    CLICK_FULL_HZ: 40,        // 5 Dec: detent click pulses at full strength up to this many a second...
    CLICK_NONE_HZ: 80,        // ...and none from this many (see detentClick). 5 Dec: was 12 / 30 (psionic001: "Notches
                              // no longer feels sharp and clicky like it used to")
    CLICK_QUIET_N: 30,        // 5 Dec: cycles after a click pulse whose shaft reversals the oscillation cut ignores
    CLICK_REV_EXTRA: 0.5,     // 5 Dec: steps further a click the other way needs (a bounce can't re-fire one)
    // 5 Dec (psionic001: "It should just gently fade in over say 3 seconds and start moving ... make that jump at 0.5 rev
    // per second"): these modes start on ENABLE / mode change without a first touch, fading in over AUTO_RAMP_S.
    // Not after a safety cut (oscillation): that still needs a turn by hand.
    AUTO_START: ['clock'],
    AUTO_RAMP_S: 3,
    CLICK_HYST: 0.15,         // click pulse: steps past the hump before it can fire again (no re-firing at rest)
    SING_MAX_FRACTION: 0.15,  // the Sing tone never uses more than 15 % of the cap
    SING_MAX_HZ: 250,
        HONEY_BACK: 0.01,         // v0.3.2 rad (~0.6 deg): unloading starts once the knob has come back this far (net)...
    HONEY_BACK_LEN: 0.01,
                              // ...then the stretch is let go per angle moved back, not per time: halves every ~0.4 deg.
                              // v0.3.1 dumped it over 5 ms on any move back over 0.3 rad/s: a 0.1 deg bounce while a hand
                              // eased off a hard push dumped the hold, the hand surged, caught, bounced: 55 Hz rumble.
    CLACK_A: 0.5,             // v0.3.3 Gear Backlash tooth clack: up to half the cap...
    CLACK_W0: 0.3,            // ...none below this impact speed (rad/s)...
    CLACK_W1: 3.0,            // ...full strength from this impact speed
    HONEY_KU: 10,             // v0.3.4 N.m/rad: extra unloading slope while a hand eases off...
    HONEY_TAU: 0.1,           // ...plus a fade with this time constant (s)...
    HONEY_W1: 1.5,            // ...and between these speeds (rad/s) of coming back, the full let-go fades in
    HONEY_W2: 3.0,
    HONEY_W1_DRAG: 8.0,       // v0.3.6 (psionic001 21 Nov, rec-20261121-125406-drag): Drag / Non-Newtonian only let go
    HONEY_W2_DRAG: 16.0,      // at once when flung back this fast; a held hand recoiled at 2.5 rad/s and set it off
    HONEY_KU_DRAG: 8.0,       // v0.3.6: gentler unload slope for Drag / Non-Newtonian (Gear Backlash keeps HONEY_KU)
    HONEY_DZ: 1.3,            // v0.3.3 damper across the honey spring, x sqrt(K J)
    NN_RELAX_S: 0.3,          // v0.3.1 Non-Newtonian stays thick this long after a fast push (it rumbled)
    FLY_KC: 2.5,              // v0.3.1 N.m/rad: wheel held to the knob by angle too, so they turn 1:1
    FLY_WD: 1.4,              // v0.3.1 wheel-only damping against the knob, x critical
    FLY_HAND_S: 0.5,          // v0.3.2 s: how long a felt hand keeps the wheel locked to the knob
    FLY_WD_DB: 0.02,           // ...ignoring speed differences under 0.2 rad/s (noise drained a free wheel)
    SWITCH_RPM: 20,           // v0.3.1 mode change above this speed: torque stays off until the knob stops
    HONEY_W_REF: 1.0,
    HONEY_K: 2.0,             // v0.3.3 N.m/rad honey spring (was 4). With the 4 ms delay a flicked knob on a 4 N.m/rad spring
                              // swung itself at ~36 Hz (light_study kick, 4-5 ms delay); 2 stays quiet up to 6 ms.
    FLY_FF: 0.03,             // N.m: Flywheel supplies the shaft's own sliding friction (measured 18 Nov)
    FLY_DEADBAND: 0.06,       // v0.3.2 (was 0.02) N.m: how wrong that friction estimate may be before the wheel feels the knob
    DRONE_U: 0.6,             // N.m at the knob = the virtual drone's full motor authority
    DRONE_KC: 2.5,            // N.m/rad: hand-to-drone coupling spring. 4 buzzed hands-off at 35 Hz on heavy drones (round 4)
    DRONE_CD: 0.5,            // coupling damping, as a fraction of C_STABLE
    // v0.5.0 Responsive modes (psionic001, 5 Dec): the knob follows a moving target (a clock hand, a metronome arm).
    FOLLOW_RPM: 30,           // a target the hand has held back is caught up at no more than this
    FOLLOW_SOFT_DEG: 4,       // the follow spring reaches its full strength this far from the target
    TICK_S: 0.08,             // Clock, ticking: each one-second jump of the hand takes this long
    METRO_RPM: 60,            // Metronome: the arm's top speed
    CLOCK_FULL_DEG: 6,        // Clock: pushes with its full Power once the hand is this far off (one second), if the
                              // 4 ms delay allows (spring never stiffer than K_STABLE)
    FOLLOW_TICK: 0.6,
    FOLLOW_KV: 0.6,
    FOLLOW_K: 2.5,            // ...and the follow spring's stiffest slope, N.m/rad: K_STABLE (5) rang at ~40 Hz
                              //    chasing a 200 bpm metronome (a moving target, 4 ms late)           // ...and the catch-up push, as a share of C_STABLE per rad/s         // Clock / Metronome tick: at most this share of the Strength
  };
  C.DT = 1 / C.LOOP_HZ;
  C.J = C.J_ROTOR + C.J_KNOB;
  // Limits set by the DRIVE's delay, measured 18 Nov 2026 on the bench A6: its torque arrives
  // ~4 ms after the command (55 Hz buzz = 1/(4 x delay)). The old 1 ms figures buzzed.
  C.DELAY_S = 0.0045;
  C.C_STABLE = 0.4 * Math.PI * C.J / C.DELAY_S;  // N·m/(rad/s), ~0.06 (half the simulator's edge)
  C.I_BAND = 10 * Math.PI / 180;   // Learn PID: I builds up only within ±10° of zero (v0.2.14)
  C.K_STABLE = 5.0;    // N·m/rad: stiffest slope that stayed quiet in the simulator with the 4 ms delay
                       // and half the seal friction (was 19 for a 1 ms delay)
  // Damping that settles a shaped feel (notch, switch, wall) of local stiffness K. Fades out
  // with speed so it is felt only as a settle, not as drag.
  C.settleDamp = (K, w) => Math.min(2 * 0.5 * Math.sqrt(Math.max(K, 0) * C.J), C.C_STABLE) / (1 + Math.pow(w / 10, 2));

  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const d2r = d => d * Math.PI / 180;
  const r2d = r => r * 180 / Math.PI;
  const toRpm = w => w * 60 / TAU;
  const fromRpm = r => r * TAU / 60;
  const lpA = (fc, dt) => 1 - Math.exp(-TAU * fc * dt);

  // Smooth 1-D value noise in [-1, 1] (for Texture)
  function hash(i) { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return 2 * (x - Math.floor(x)) - 1; }
  function noise(u) {
    const i = Math.floor(u), f = u - i, s = f * f * (3 - 2 * f);
    return lerp(hash(i), hash(i + 1), s);
  }

  const springFullDeg = stiff => 1800 * Math.pow(30 / 1800, stiff / 100);
  const fmtWind = d => d >= 360 ? (d / 360).toFixed(1) + ' turns' : Math.round(d) + '°';

  // ---------------------------------------------------------------------------
  // Modes and their sliders. 0-100 sliders are "% of what the cap allows".
  // ---------------------------------------------------------------------------
  // v0.6.0 Games (psionic001, 5 Dec): the list in the left menu's Games group, in this order (app/games.js)
  const GAME_NAMES = ['Sketch Pad', 'Buzz Wire', 'Camera Wheels', 'Marble Maze', 'Bow and Arrow', 'Paddle Ball',
    'Moon Lander', 'Lock Pick', 'Catapult', 'Balance Pole', 'Fishing Reel', 'Crane Drop', 'Road Steer', 'Beat Keeper', 'Canyon Jump', 'Sky Drop Rescue', 'Plank Walk', 'Ball Basket'];
  const MODES = [
    { id: 'free', name: 'Free', sub: 'No effect',
      desc: 'Zero torque. The shaft turns with just its own weight and bearing drag.',
      params: [] },
    { id: 'setpos', name: 'Set Position', sub: 'Place it, press SET',
      desc: 'A light drag so you can place the shaft by hand. SET makes this angle the zero for every mode.',
      params: [{ k: 'drag', label: 'Drag', min: 0, max: 100, step: 1, def: 15, unit: '%' }],
      actions: ['set'] },
    { id: 'drag', name: 'Drag', sub: 'Stir thick honey',
      desc: 'Built like the Ratchet nut. Grip is a steady hold at any speed, even dead slow. Thickness is honey: the faster you turn, the harder it pushes back, up to the cap at about 10 rpm at 200 %. It never springs back when you let go.',
      params: [
        { k: 'amount', label: 'Thickness', min: 0, max: 200, step: 1, def: 60, unit: '%' },
        { k: 'grip', label: 'Grip (steady)', min: 0, max: 100, step: 1, def: 25, unit: '%' }] },
    { id: 'nonnewt', name: 'Non-Newtonian', sub: 'Slow is easy, fast is hard',
      desc: 'Like cornflour and water: a slow stir moves through it easily, a fast one meets almost solid resistance. Shock response sets how low a speed it locks up at (150 down to 15 rpm).',
      params: [
        { k: 'base', label: 'Slow-stir drag', min: 0, max: 100, step: 1, def: 15, unit: '%' },
        { k: 'thick', label: 'Lock-up strength', min: 0, max: 100, step: 1, def: 70, unit: '%' },
        { k: 'shock', label: 'Shock response', min: 0, max: 100, step: 1, def: 50, unit: '%' }] },
    { id: 'spring', name: 'Spring', sub: 'Returns to zero',
      desc: 'A clock spring: wind it and it pulls back to zero, however many turns you wind. Damping is automatic so it settles without overshoot. Preload carries it the last few degrees home.',
      params: [
        { k: 'stiff', label: 'Stiffness', min: 0, max: 100, step: 1, def: 40, unit: '%',
          show: v => `${v} %  ·  full pull at ${fmtWind(springFullDeg(v))}` },
        { k: 'preload', label: 'Preload', min: 0, max: 40, step: 1, def: 15, unit: '%' }] },
    { id: 'pid', name: 'Learn PID', sub: 'P, I and D exposed',
      desc: 'The spring with its controller opened up. P pulls toward zero, I removes leftover offset, D damps the motion.',
      params: [
        { k: 'p', label: 'P  (stiffness)', min: 0, max: 100, step: 1, def: 35, unit: '%' },
        { k: 'i', label: 'I  (offset removal)', min: 0, max: 100, step: 1, def: 0, unit: '%' },
        { k: 'd', label: 'D  (damping)', min: 0, max: 100, step: 1, def: 15, unit: '%' }],
      actions: ['resetI'] },
    { id: 'drone', name: 'Drone Arm', sub: 'Tune a virtual drone',
      desc: 'Hold one arm of a virtual drone. The PID flies the drone (its weight, arm length, motor lag and thrust are simulated in software), and you feel it fight back through the arm. A 5-inch quad wants a quick, light tune; a heavy-lift X8 with 30-inch props needs far more D and gentler P, or it wobbles. Tip it past 100 degrees and it crashes (torque off, turn the knob to fly again). Weight, arm, props and power are used with Custom.',
      params: [
        { k: 'preset', label: 'Drone', type: 'choice', def: 1,
          options: [{ v: 1, label: '5-inch freestyle quad' }, { v: 2, label: '7-inch long range' },
                    { v: 3, label: '10-inch cinelifter' }, { v: 4, label: 'Heavy-lift X8, 30-inch props' },
                    { v: 0, label: 'Custom (sliders below)' }] },
        { k: 'p', label: 'P', min: 0, max: 100, step: 1, def: 55, unit: '' },
        { k: 'i', label: 'I', min: 0, max: 100, step: 1, def: 0, unit: '' },
        { k: 'd', label: 'D', min: 0, max: 100, step: 1, def: 45, unit: '' },
        { k: 'payload', label: 'Payload, off-centre', min: 0, max: 10, step: 0.1, def: 0, unit: ' kg' },
        { k: 'mass', label: 'Weight (Custom)', min: 0.2, max: 25, step: 0.05, def: 0.65, unit: ' kg' },
        { k: 'arm', label: 'Arm length (Custom)', min: 50, max: 800, step: 5, def: 110, unit: ' mm' },
        { k: 'prop', label: 'Prop size (Custom)', min: 2, max: 32, step: 0.5, def: 5, unit: ' in' },
        { k: 'twr', label: 'Thrust-to-weight (Custom)', min: 1.3, max: 12, step: 0.1, def: 8, unit: '' }],
      actions: ['resetI'] },
    { id: 'notch', name: 'Notches', sub: 'Even clicks',
      desc: 'Even detents all the way round. Fine notches are shallow: the drive acts about 4 ms late, so steep slopes buzz. Bigger steps can be deeper.',
      params: [
        { k: 'step', label: 'Step', min: 0.5, max: 5, step: 0.5, def: 2, unit: '°' },
        { k: 'depth', label: 'Depth', min: 0, max: 100, step: 1, def: 50, unit: '%' },
        { k: 'sharp', label: 'Click sharpness', min: 0, max: 100, step: 1, def: 0, unit: '%' }] },
    { id: 'switch', name: 'Rotary Switch', sub: 'Snap positions',
      desc: 'A few strong positions you snap into, like a selector switch.',
      params: [
        { k: 'n', label: 'Positions', min: 2, max: 24, step: 1, def: 8, unit: '' },
        { k: 'snap', label: 'Snap strength', min: 0, max: 100, step: 1, def: 60, unit: '%' },
        { k: 'sharp', label: 'Click sharpness', min: 0, max: 100, step: 1, def: 0, unit: '%' }] },
    { id: 'endstop', name: 'End Stops', sub: 'Walls at each end',
      desc: 'Free in the middle with a wall at each end. Cushion sets how gradually the wall builds up.',
      params: [
        { k: 'range', label: 'Range  ±', min: 10, max: 180, step: 5, def: 90, unit: '°' },
        { k: 'tension', label: 'Wall tension', min: 0, max: 100, step: 1, def: 70, unit: '%' },
        { k: 'cushion', label: 'Cushion', min: 1, max: 45, step: 1, def: 10, unit: '°' }] },
    { id: 'magnet', name: 'Magnet Ends', sub: 'Sticks to each end',
      desc: 'End stops turned inside out: a magnet at each end pulls the knob onto it, and the middle pushes you off to one side. It will not rest in the middle unless you give it a middle deadband.',
      params: [
        { k: 'range', label: 'Range  ±', min: 10, max: 180, step: 5, def: 60, unit: '°' },
        { k: 'pull', label: 'Magnet pull', min: 0, max: 100, step: 1, def: 60, unit: '%' },
        { k: 'reach', label: 'Reach', min: 5, max: 120, step: 5, def: 45, unit: '°' },
        { k: 'dead', label: 'Middle deadband  ±', min: 0, max: 90, step: 1, def: 0, unit: '°' }] },
    { id: 'ratchet', name: 'Ratchet', sub: 'Do up a nut',
      desc: 'A ratchet spanner on a nut. Tightening turns the nut: a firm, steady drag that builds as the nut tightens. Backing off, the pawl clicks over the teeth: tiny, sharp clicks, always lighter than the nut.',
      params: [
        { k: 'dir', label: 'Direction', type: 'choice', def: 1,
          options: [{ v: 1, label: 'Tightens clockwise' }, { v: -1, label: 'Tightens anticlockwise' }] },
        { k: 'tension', label: 'Nut tension', min: 0, max: 100, step: 1, def: 50, unit: '%' },
        { k: 'build', label: 'Tightens up by', min: 0, max: 100, step: 1, def: 60, unit: '%' },
        { k: 'step', label: 'Click step', min: 1, max: 15, step: 0.5, def: 5, unit: '°' },
        { k: 'click', label: 'Click strength', min: 0, max: 100, step: 1, def: 50, unit: '%' },
        { k: 'sharp', label: 'Click sharpness', min: 0, max: 100, step: 1, def: 0, unit: '%' }],
      actions: ['newNut'] },
    { id: 'texture', name: 'Texture', sub: 'Gritty, bumpy',
      desc: 'A rough, uneven feel as you turn, from fine grit to coarse bumps.',
      params: [
        { k: 'rough', label: 'Roughness', min: 0, max: 100, step: 1, def: 40, unit: '%' },
        { k: 'grain', label: 'Grain size', min: 0.5, max: 10, step: 0.5, def: 2, unit: '°' }] },
    { id: 'flywheel', name: 'Flywheel', sub: 'Spin it, it coasts',
      desc: 'A virtual wheel joined to the shaft. Spin it and it coasts. Friction 0 % = no friction at all: the motor also cancels the shaft\'s own drag, so it spins until your hand slows it. Heavy wheels saturate at the cap.',
      params: [
        { k: 'mass', label: 'Wheel weight', min: 0, max: 2, step: 0.05, def: 1, unit: ' kg' },
        { k: 'dia', label: 'Wheel diameter', min: 100, max: 400, step: 10, def: 250, unit: ' mm' },
        { k: 'fric', label: 'Friction', min: 0, max: 100, step: 1, def: 20, unit: '%' }] },
    // 5 Dec (psionic001: "a sectored chocolate wheel ... with a flipper at the top ... a digital version of its analogue
    // counterpart ... make sure I have a flexible rubber flipper at the top"). The Flywheel's virtual wheel, with a
    // peg between every two sectors and a rubber flipper at the top that each peg has to bend past.
    { id: 'choc', name: 'Chocolate Wheel', sub: 'Spin it, the flipper picks',
      desc: 'A spinning prize wheel. Give it a good spin: it coasts like a heavy wheel, and every peg flicks past the rubber flipper at the top with a slap. As it slows, the flipper starts to catch the pegs, and the last one may not make it over and rocks back into the sector before. The sector under the flipper when it stops wins. Rubber sets how much of each push the flipper gives back.',
      params: [
        { k: 'n', label: 'Sectors', min: 4, max: 24, step: 1, def: 9, unit: '' },
        { k: 'mass', label: 'Wheel weight', min: 0.2, max: 2, step: 0.05, def: 1, unit: ' kg' },
        { k: 'dia', label: 'Wheel diameter', min: 100, max: 400, step: 10, def: 300, unit: ' mm' },
        { k: 'fric', label: 'Friction', min: 0, max: 100, step: 1, def: 10, unit: '%' },
        { k: 'flip', label: 'Flipper stiffness', min: 10, max: 100, step: 1, def: 50, unit: '%' },
        { k: 'rubber', label: 'Rubber (gives back)', min: 0, max: 100, step: 1, def: 60, unit: '%' },
        { k: 'click', label: 'Flipper slap', min: 0, max: 100, step: 1, def: 60, unit: '%' }] },
    { id: 'menu', name: 'Menu List', sub: 'Positions with ends',
      desc: 'A row of positions you click through, with a wall past the first and last, like a menu or volume steps on a smart knob. Starts at position 0 where you touch it.',
      params: [
        { k: 'n', label: 'Positions', min: 2, max: 40, step: 1, def: 10, unit: '' },
        { k: 'step', label: 'Spacing', min: 5, max: 45, step: 1, def: 15, unit: '°' },
        { k: 'snap', label: 'Click strength', min: 0, max: 100, step: 1, def: 60, unit: '%' },
        { k: 'wall', label: 'End wall', min: 0, max: 100, step: 1, def: 100, unit: '%' },
        { k: 'sharp', label: 'Click sharpness', min: 0, max: 100, step: 1, def: 0, unit: '%' }] },
    { id: 'radio', name: 'Radio Tuner', sub: 'Find the stations',
      desc: 'An old tuning dial, many turns long. Stations sit at uneven places and pull you in as you get close; between them a fine hiss of static, which fades as you lock on.',
      params: [
        { k: 'n', label: 'Stations per turn', min: 1, max: 12, step: 1, def: 4, unit: '' },
        { k: 'lock', label: 'Lock-in pull', min: 0, max: 100, step: 1, def: 50, unit: '%' },
        { k: 'reach', label: 'Station width', min: 2, max: 30, step: 1, def: 8, unit: '°' },
        { k: 'hiss', label: 'Static', min: 0, max: 100, step: 1, def: 40, unit: '%' }] },
    { id: 'bungee', name: 'Bungee', sub: 'Slack, then stretch',
      desc: 'Slack in the middle, then an elastic cord that gets firmer the further you stretch it, each way. Let go and it pulls back to the slack.',
      params: [
        { k: 'slack', label: 'Slack  ±', min: 0, max: 180, step: 5, def: 30, unit: '°' },
        { k: 'stretch', label: 'Stretch to full', min: 20, max: 720, step: 10, def: 180, unit: '°' },
        { k: 'strength', label: 'Strength', min: 0, max: 100, step: 1, def: 60, unit: '%' }] },
    // 6 Dec (psionic001: "Like a push to release cupboard closure. Push in and it pushes back a little and it's locked, then
    // push in again and it springs out"). Clockwise = pushing the door in. Starts closed (latched).
    { id: 'latch', name: 'Push Latch', sub: 'Push to open, push to close',
      desc: 'A push-to-open cupboard catch. Turning clockwise pushes the door in. Closed: push in past the stop and let go, and the spring pops the door out. Open: push it in until it bottoms out, let go, and it springs back a little and stays latched. A click each time the catch moves.',
      params: [
        { k: 'out', label: 'Pop-out distance', min: 20, max: 180, step: 5, def: 60, unit: '°' },
        { k: 'push', label: 'Push-in travel past closed', min: 6, max: 30, step: 1, def: 12, unit: '°' },
        { k: 'spring', label: 'Spring', min: 0, max: 100, step: 1, def: 50, unit: '%' },
        { k: 'click', label: 'Catch click', min: 0, max: 100, step: 1, def: 60, unit: '%' }] },
    // 6 Dec (psionic001: "a freewheel version that has an anti slam ... slam a drawer closed, but when almost closed it comes
    // to a gentle stop"). The Flywheel's virtual body as a drawer on runners; clockwise = closing.
    { id: 'drawer', name: 'Soft-Close Drawer', sub: 'Slam it, it closes gently',
      desc: 'A heavy drawer on runners. Anticlockwise pulls it open, clockwise pushes it shut. Give it a shove and it rolls; in the last stretch a soft-close damper catches it and draws it gently shut, however hard you slam it. It stops with a clunk when pulled fully open.',
      params: [
        { k: 'mass', label: 'Drawer weight', min: 0.5, max: 10, step: 0.5, def: 3, unit: ' kg' },
        { k: 'travel', label: 'Knob turn, closed to fully open', min: 90, max: 1080, step: 10, def: 720, unit: '°' },
        { k: 'zone', label: 'Soft-close zone', min: 10, max: 90, step: 1, def: 40, unit: '°' },
        { k: 'soft', label: 'Soft-close damper', min: 0, max: 100, step: 1, def: 70, unit: '%' },
        { k: 'fric', label: 'Runner friction', min: 0, max: 100, step: 1, def: 15, unit: '%' }] },
    { id: 'backlash', name: 'Gear Backlash', sub: 'Loose gears, real load',
      desc: 'A worn gear train. Free play, then the teeth meet with a clack and you drive the load. Every change of direction crosses the play again.',
      params: [
        { k: 'play', label: 'Play', min: 1, max: 40, step: 1, def: 10, unit: '°' },
        { k: 'load', label: 'Load grip', min: 0, max: 100, step: 1, def: 30, unit: '%' },
        { k: 'visc', label: 'Load drag', min: 0, max: 100, step: 1, def: 30, unit: '%' }] },
    { id: 'safe', name: 'Safe Dial', sub: 'Crack the combination',
      desc: 'A safe dial with 100 light clicks a turn. Turn right to the first number, left to the second, right to the third. Feel for the sharp tick of the tumbler at each correct number. Then the bolt opens and the dial spins free. Turning back more than 3 numbers scrambles it. Lock starts again.',
      params: [
        { k: 'n1', label: '1st number (right)', min: 0, max: 99, step: 1, def: 25, unit: '' },
        { k: 'n2', label: '2nd number (left)', min: 0, max: 99, step: 1, def: 60, unit: '' },
        { k: 'n3', label: '3rd number (right)', min: 0, max: 99, step: 1, def: 10, unit: '' },
        { k: 'click', label: 'Click strength', min: 0, max: 100, step: 1, def: 50, unit: '%' }],
      actions: ['lock'] },
    // v0.5.0 Responsive (psionic001, 5 Dec: "outside data feeding these motors"). These modes move the knob
    // themselves, after the usual first touch. A hand can always hold them back (Strength sets how hard they push).
    { id: 'clock', name: 'Clock', sub: 'A second hand you can feel', group: 'resp',
      desc: 'The knob is the second hand of a clock, set to your computer\'s time: one turn a minute. Ticking jumps 6 degrees every second with a tick you can feel, like a quartz clock. Smooth sweeps round without stopping, like a mechanical watch. It holds each second with the Power you set: push it on or hold it back and it returns to the right second when you let go. Unlike the other modes it starts by itself: ENABLE fades it in over 3 seconds and it turns to the right time at half a turn a second.',
      params: [
        { k: 'style', label: 'Hand', type: 'choice', def: 0,
          options: [{ v: 0, label: 'Ticking (quartz, 60 steps)' }, { v: 1, label: 'Smooth sweep' }] },
        // 5 Dec (psionic001): "it just feels too weak. A slider ... from 0 to 50 % of max torque, and it simply just tries
        // to hold at each of its positions". % of the motor's rated torque (2.39 N.m); the torque cap still applies.
        { k: 'power', label: 'Power (of motor max)', min: 0, max: 50, step: 1, def: 25, unit: '%' },
        { k: 'click', label: 'Tick you feel', min: 0, max: 100, step: 1, def: 80, unit: '%' },
        // 5 Dec (psionic001): "clock should be in seconds not degrees". Display only: the dial and trace read in seconds.
        { k: 'units', label: 'Dial reads', type: 'choice', def: 0,
          options: [{ v: 0, label: 'Seconds (0 to 60)' }, { v: 1, label: 'Degrees' }] }] },
    { id: 'metro', name: 'Metronome', sub: 'Swings and ticks in time', group: 'resp',
      desc: 'A metronome arm: the knob swings side to side in time and ticks at the end of each swing. The first beat of each bar ticks harder. Rest a finger on it to feel the beat, or hold it still and feel each beat push. It starts after your first touch, like every mode.',
      params: [
        { k: 'bpm', label: 'Tempo', min: 30, max: 200, step: 1, def: 90, unit: ' bpm' },
        { k: 'swing', label: 'Swing  ±', min: 5, max: 45, step: 1, def: 20, unit: '°' },
        { k: 'beats', label: 'Beats per bar', min: 1, max: 8, step: 1, def: 4, unit: '' },
        { k: 'strength', label: 'Strength', min: 5, max: 100, step: 1, def: 50, unit: '%' },
        { k: 'click', label: 'Beat tick', min: 0, max: 100, step: 1, def: 80, unit: '%' },
        // 5 Dec (psionic001): "a sharper tick at each end like the real thing". 100 % = a 2 ms knock.
        { k: 'sharp', label: 'Tick sharpness', min: 0, max: 100, step: 1, def: 100, unit: '%' }] },
    // v0.4.0 (psionic001, 2 Dec): two knobs, one feel. Needs exactly two drives on the cable (live) or runs as two
    // virtual knobs (simulator). Both knobs use this mode together; the Pair class below links them.
    { id: 'pair', name: 'Two knob demo', sub: 'Two knobs, one feel',
      desc: 'Linked shaft: turn either knob and the other follows; hold one and the other feels held. Reversed turns the second knob the other way, like meshed gears; a gear ratio makes knob A turn easily while knob B pushes that many times harder. Two-key launch: both keys must click into their end stop within the time window. Tug of war: two people, one knob each, both turn clockwise; drag the rope past the line to win, or choose Handshake just to feel each other. Handicap gives the weaker player a lighter gear: they push less hard but turn further. Remote surgery: knob A is your hand, knob B the robot; B can touch an obstacle (wall, sponge or notch) A cannot, and added delay shows why remote surgery is hard. Two-person safe: each person dials their own number by feel, A first, then B while A holds. Geared together: the dials drag each other through a slipping clutch, so A has to hold firm while B dials.',
      params: [
        { k: 'kind', label: 'Demo', type: 'choice', def: 0,
          options: [{ v: 0, label: 'Linked shaft' }, { v: 1, label: 'Two-key launch' }, { v: 2, label: 'Tug of war' },
                    { v: 3, label: 'Remote surgery' }, { v: 4, label: 'Two-person safe' }, { v: 5, label: 'Game' }] },
        // v0.6.0 (5 Dec) Games: which game (chosen in the left menu's Games group; see app/games.js)
        { k: 'game', label: 'Game', type: 'choice', def: 0, for: [5],
          options: GAME_NAMES.map((n, i) => ({ v: i, label: n })) },
        { k: 'ratio', label: 'Gear ratio (A turns per B turn)', min: 1, max: 8, step: 1, def: 1, unit: ' : 1', for: [0] },
        { k: 'reverse', label: 'Direction', type: 'choice', def: 0, for: [0],
          options: [{ v: 0, label: 'Same way' }, { v: 1, label: 'Reversed' }] },
        { k: 'stiff', label: 'Link stiffness', min: 10, max: 100, step: 1, def: 60, unit: '%', for: [0, 2, 3] },
        { k: 'slip', label: 'Slips after', min: 5, max: 90, step: 1, def: 60, unit: '°', for: [0] },
        { k: 'key', label: 'Key turn', min: 45, max: 120, step: 5, def: 90, unit: '°', for: [1] },
        { k: 'window', label: 'Turn both within', min: 0.1, max: 2, step: 0.1, def: 0.5, unit: ' s', for: [1] },
        { k: 'spring', label: 'Key spring', min: 10, max: 100, step: 1, def: 40, unit: '%', for: [1] },
        { k: 'tmode', label: 'Play', type: 'choice', def: 0, for: [2],
          options: [{ v: 0, label: 'Contest (win line)' }, { v: 1, label: 'Handshake (just feel)' }] },
        { k: 'line', label: 'Win line (contest)', min: 30, max: 180, step: 5, def: 90, unit: '°', for: [2] },
        { k: 'hcap', label: 'Handicap', min: 0, max: 75, step: 5, def: 0, unit: ' %', for: [2] },
        { k: 'hfor', label: 'Handicap helps', type: 'choice', def: 0, for: [2],
          options: [{ v: 0, label: 'Player A' }, { v: 1, label: 'Player B' }] },
        { k: 'delay', label: 'Added delay', min: 0, max: 200, step: 5, def: 0, unit: ' ms', for: [3] },
        { k: 'obst', label: 'Obstacle at knob B', type: 'choice', def: 0, for: [3],
          options: [{ v: 0, label: 'Hard wall' }, { v: 1, label: 'Soft sponge' }, { v: 2, label: 'Notch' }] },
        { k: 'wall', label: 'Obstacle at', min: 15, max: 180, step: 5, def: 45, unit: '°', for: [3] },
        { k: 'nA', label: 'Knob A number', min: 0, max: 99, step: 1, def: 30, unit: '', for: [4] },
        { k: 'nB', label: 'Knob B number', min: 0, max: 99, step: 1, def: 70, unit: '', for: [4] },
        { k: 'click', label: 'Click strength', min: 0, max: 100, step: 1, def: 50, unit: '%', for: [4] },
        { k: 'geared', label: 'Dials', type: 'choice', def: 0, for: [4],
          options: [{ v: 0, label: 'Separate' }, { v: 1, label: 'Geared together (harder)' }] }],
      actions: ['set'] },
  ];
  const MODE_BY_ID = Object.fromEntries(MODES.map(m => [m.id, m]));

  const SING_PARAMS = [
    { k: 'start', label: 'Starts at', min: 0, max: 95, step: 1, def: 60, unit: '% of cap' },
    { k: 'vol', label: 'Volume', min: 0, max: 100, step: 1, def: 40, unit: '%' },
    { k: 'lo', label: 'Low note', min: 40, max: 200, step: 5, def: 80, unit: ' Hz' },
    { k: 'hi', label: 'High note', min: 60, max: C.SING_MAX_HZ, step: 5, def: 220, unit: ' Hz' },
    { k: 'wave', label: 'Tone', type: 'choice', def: 0,
      options: [{ v: 0, label: 'Smooth hum' }, { v: 1, label: 'Buzzy' }] },
  ];
  // 5 Dec (psionic001): not Notches, Rotary Switch or Flywheel any more ("doesn't work" / "let's forget that one")
  const SING_MODES = new Set(['spring', 'pid', 'endstop', 'nonnewt', 'drag']);

  function defaults(list) { const o = {}; for (const p of list) o[p.k] = p.def; return o; }

  // ---------------------------------------------------------------------------
  // Torque laws. th = angle from zero (rad), w = speed (rad/s), a = accel (rad/s²).
  // st = mutable state (null when drawing curves). Returns { T, limited }.
  // Positive torque turns clockwise (increasing angle).
  // ---------------------------------------------------------------------------
  // Click pulse (psionic001, 18 Nov): a short open-loop torque doublet fired once per detent crossing. First half
  // against the motion, second half with it: a crisp tick with no net push, so the 4 ms drive delay can't
  // build it into a buzz. Sharpness 1..100 %: 8 ms soft .. 2 ms sharp, and stronger as it gets shorter.
  function pulseFire(st, sharp, dir, cap) {
    const x = sharp / 100;
    st.pulseN = 2 * Math.round(4 - 3 * x); st.pulseLeft = st.pulseN; st.pulseDir = dir;
    st.pulseA = cap * (0.3 + 0.5 * x);
    st.pulseQuiet = C.CLICK_QUIET_N;
  }
  function pulseTorque(st) {
    if (!st || !(st.pulseLeft > 0)) return 0;
    const i = st.pulseN - st.pulseLeft; st.pulseLeft -= 1;
    return (i < st.pulseN / 2 ? -1 : 1) * st.pulseDir * st.pulseA;
  }
  // detent index with hysteresis: fires when the knob passes the hump between two notches (u in steps)
  function detentClick(st, sharp, u, cap) {
    if (!st || !(sharp > 0)) return;
    if (st.clickIdx === null) { st.clickIdx = Math.floor(u + 0.5); return; }
    // 5 Dec: a click the other way from the last one needs CLICK_REV_EXTRA more travel (the kick of a sharp click
    // at a high cap bounced the light knob back over the edge; a hand turning back just loses that one click)
    const h = 0.5 + C.CLICK_HYST, hu = h + (st.clickDir === -1 ? C.CLICK_REV_EXTRA : 0), hd = h + (st.clickDir === 1 ? C.CLICK_REV_EXTRA : 0);
    let dir = 0;
    if (u > st.clickIdx + hu) dir = 1; else if (u < st.clickIdx - hd) dir = -1;
    if (!dir) return;
    st.clickIdx = Math.floor(u + 0.5);
    // 5 Dec (psionic001: "Notches randomly the notches turns off and just slips"; rec 22:13, 2.5 deg notches, sharpness
    // 82 %, ~100 clicks/s of ~1 N.m shook the knob into the oscillation cut): clicks fade out as they come faster,
    // full up to CLICK_FULL_HZ, none from CLICK_NONE_HZ (a fast spin is a smooth purr of the notches alone)
    const dt = st.clickT === null ? 1 : st.now - st.clickT; st.clickT = st.now;
    // 5 Dec (psionic001: notches "no longer feel sharp and clicky"): the real cause of the 5 Dec cut-outs was that a sharp
    // click (0.85 N.m for 2 ms at a 50 % cap) swings the bare knob through ~60 rpm both ways, which the oscillation
    // cut counted, even turning slowly. Now the cut ignores the shaft's reversals for CLICK_QUIET_N ms after a click
    // that carries on the way the last one went (a hand turning), so clicks keep full strength up to 40 a second.
    // A click that goes the other way gets no quiet window, so a click-driven buzz is still caught.
    const same = dir === st.clickDir; st.clickDir = dir;
    const f = clamp((C.CLICK_NONE_HZ - 1 / Math.max(dt, 1e-3)) / (C.CLICK_NONE_HZ - C.CLICK_FULL_HZ), 0, 1);
    if (f > 0) { pulseFire(st, sharp, dir, cap); st.pulseA *= f; if (!same) st.pulseQuiet = 0; }
  }

  // v0.5.0 Responsive: angle into [-pi, pi), and a soft spring + damper that follows a moving target (tgt rad,
  // wt rad/s). A held-back knob is caught up at FOLLOW_RPM or less (the speed governor in tick()).
  const wrapPi = x => x - TAU * Math.floor((x + Math.PI) / TAU);
  // The spring pulls toward st.fx, a stand-in for the target that moves to it at the target's own speed plus
  // FOLLOW_RPM, and never runs more than FOLLOW_SOFT_DEG ahead of the knob. So a hand that holds the knob feels
  // the full Strength, and once let go the knob catches up at about FOLLOW_RPM (a jump to a target that ran on
  // 90 deg reached 125 rpm through the 4 ms delay). ff covers the shaft's own sliding friction along the way.
  function follow(p, th, tgt, wt, w, cap, st, wrap) {
    const F = (p.strength / 100) * cap;
    let k = F / d2r(C.FOLLOW_SOFT_DEG), limited = false;
    if (k > C.FOLLOW_K) { k = C.FOLLOW_K; limited = true; }
    const c = Math.min(2 * 0.7 * Math.sqrt(k * C.J), C.C_STABLE);
    let x = wrap ? th - wrapPi(th - tgt) : tgt, xv = wt;
    if (st) {
      if (st.fx === null) st.fx = th;
      const d = wrap ? wrapPi(tgt - st.fx) : tgt - st.fx, lim = (Math.abs(wt) + fromRpm(C.FOLLOW_RPM)) * C.DT;
      const E = d2r(C.FOLLOW_SOFT_DEG);
      x = st.fx + clamp(d, -lim, lim);
      st.fcatch = Math.abs(d) > lim;                               // (no ticks while catching up)
      if (st.fcatch) xv = clamp(d, -lim, lim) / C.DT;   // catching up (never the knob's own speed: that
      x = th + clamp(x - th, -E, E);                              // took the damping away, 200 bpm rang)
      st.fx = x;
    }
    const ff = xv === wt ? Math.min(F, C.FLY_FF) * Math.tanh(xv / 0.1) : 0;
    let T = clamp(-k * (th - x), -F, F) - c * (w - xv) + ff;
    // push like a speed servo: never along faster than the target plus FOLLOW_RPM (a held, wound-up follow
    // spring let go reached 104 rpm: its stored energy alone is ~100 rpm on this shaft)
    const vc = fromRpm(C.FOLLOW_RPM);
    if (T > 0) T = Math.min(T, C.FOLLOW_KV * C.C_STABLE * (Math.max(wt, 0) + vc - w));
    else if (T < 0) T = Math.max(T, C.FOLLOW_KV * C.C_STABLE * (Math.min(wt, 0) - vc - w));
    return { T, limited };
  }

  // Learn PID gains, shared by the torque and speed-loop versions.
  function pidGains(p) { return [Math.pow(p.p / 100, 1.5) * 0.8 * C.K_STABLE, (p.i / 100) * 40]; }
  // Learn PID I term (v0.2.14 rules): builds only near zero, drains elsewhere and after crossing.
  function pidIntegrate(th, cap, st, kp, ki) {
    if (!st) return 0;
    if (ki > 0) {
      if (Math.abs(th) < C.I_BAND) st.integ += th * C.DT; else st.integ *= 1 - C.DT / 0.1;
      if (th * st.integ < 0) st.integ *= 1 - C.DT / 0.05;
      const lim = 0.25 * cap / Math.max(kp * ki, 1e-6);
      st.integ = clamp(st.integ, -lim, lim);
    } else st.integ = 0;
    return -kp * ki * st.integ;
  }

  // v0.2.15 speed mode (CSV): the drive's speed loop resists any speed with Kv, inside the drive.
  // Target speed vt = (1 - D/Kv)·w gives damping D (0..Kv); a P/I torque T is added as T/Kv.
  function speedCommand(id, p, th, w, cap, st, Kv, ramp, limRpm) {
    let tpi = 0, D;
    if (id === 'drag') D = Kv * Math.min(1, p.amount / 200);
    else if (id === 'nonnewt') {
      // cornflour: thin when stirred slowly, nearly solid once past the thickening speed
      const Db = Kv * 0.25 * p.base / 100, Dt = Math.max(Db, Kv * p.thick / 100);
      const vth = fromRpm(lerp(150, 15, p.shock / 100));
      const x = Math.pow(Math.abs(w) / vth, 4);
      D = Db + (Dt - Db) * x / (1 + x);
    } else {
      const [kp, ki] = pidGains(p);
      D = Kv * p.d / 100;
      const iT = pidIntegrate(th, cap, st, kp, ki);
      tpi = -kp * th + iT;
      if (st) st.pid = { p: -kp * th, i: iT, d: -D * w };
    }
    D = Math.min(D, Kv) * ramp;
    const lim = fromRpm(limRpm);
    return [(1 - D / Kv) * w + clamp(ramp * tpi / Kv, -lim, lim), D];
  }

  // v0.3 "honey" element (psionic001, 19 Nov: Ratchet's nut already feels like the drag he wants). A stiff spring
  // (K <= K_STABLE) in series with a fluid: nothing moves the fluid below the yield torque Tc (the nut's grip),
  // above it the fluid flows at (torque - Tc) / c. Because the fluid lives in software, its viscosity c is not
  // limited by the 4 ms drive delay: the drive only ever sees the spring, which IS within the limit.
  // Honey never springs back: when the knob moves back towards the fluid (unloading), the stored stretch is
  // let go within ~5 ms, so releasing the knob after a hard push doesn't fling it back.
  // Returns the torque on the knob (opposes the stretch). st[key] = the spring's stretch (rad).
  // v0.3.2: a damper across the spring (it acts on the spring's own stretching, so steady stirring is no
  // heavier). Without it a knob let go after a hard push swung itself up through the 4 ms delay.
  function honey(st, key, w, K, Tc, c, Tmax, w1 = C.HONEY_W1, w2 = C.HONEY_W2, ku = C.HONEY_KU) {
    const e0 = st[key] || 0;
    let e = e0 + w * C.DT, drop = 0;
    // How far the knob has come back since the stretch was last building (a hand tremor nets out to ~0)
    let b = st[key + 'B'] || 0;
    b = w * e < 0 ? Math.min(2 * C.HONEY_BACK, b + Math.abs(w) * C.DT) : Math.max(0, b - Math.abs(w) * C.DT);
    st[key + 'B'] = b;
    if (w * e < 0 && b > C.HONEY_BACK) {                 // unloading: no spring-back
      // v0.3.4 (psionic001 20 Nov, rec-20261120-163454-drag: rumble at every stroke end). v0.3.3 let go of up to half
      // the hold within 3 ms of the knob coming back, so the hand surged and bounced at ~30 Hz. Now, while a hand
      // eases off (knob coming back slower than 1.5 rad/s), the hold goes at most HONEY_KU N.m per rad of travel
      // plus a smooth fade (time constant HONEY_TAU), like the Ratchet nut's spring; only a fast fling back
      // (3 rad/s and up = nobody holding it) still lets go at once.
      const full = Math.abs(e) * (1 - Math.exp(-Math.abs(w) * C.DT / C.HONEY_BACK_LEN));
      const sf = clamp((Math.abs(w) - w1) / (w2 - w1), 0, 1);
      let d = Math.min(full, ku / K * Math.abs(w) * C.DT + sf * full);
      d = Math.min(Math.abs(e), d + Math.abs(e) * (1 - Math.exp(-C.DT / C.HONEY_TAU)));
      drop = Math.sign(e) * d; e -= drop;
    }
    const f = K * Math.abs(e);
    if (f > Tc) {
      const x = c > 1e-9 ? (f - Tc) * Math.exp(-K * C.DT / c) : 0;     // exact relaxation over one cycle
      e = Math.sign(e) * (Tc + x) / K;
    }
    const em = Tmax / K;
    e = clamp(e, -em, em);
    st[key] = e;
    const D = Math.min(C.HONEY_DZ * Math.sqrt(K * C.J), C.C_STABLE);
    // v0.3.3: no passivity cut. v0.3.2 zeroed the torque whenever honey was 'ahead' on energy: with a light
    // finger that switched full <-> 0 about 65 times a second (psionic001's 19 Nov blackboxes) = the rumble and the
    // oscillation cut-outs. The softer spring fixes the swing it was there for, without switching.
    return clamp(-K * e - D * (e - e0 + drop) / C.DT, -Tmax, Tmax);
  }
  // The same element in steady flow (curve previews: no state).
  const honeySteady = (w, Tc, c, Tmax) => -Math.sign(w) * Math.min(Tmax, (Math.abs(w) > 1e-6 ? Tc : 0) + c * Math.abs(w));

  // v0.3.1 Safe Dial combination (psionic001, 19 Nov), u = dial position in numbers (100 a turn):
  //   1. turn RIGHT 3 or more full turns and stop on the 1st number,
  //   2. turn LEFT, pass the 2nd number once and stop on it the 2nd time,
  //   3. turn RIGHT until you reach the 3rd number: the bolt opens.
  // A stop anywhere else scrambles it (start again at 1). Stops are counted within 1 number. A reversal only
  // counts after moving back 0.6 of a number, so hand tremor isn't a stop. The tumbler ticks (a sharp
  // pulse) when it picks up: the 1st number after 3 turns, each pass of the 2nd, and the 3rd.
  function safeStep(st, p, u, cap) {
    // v0.3.5 (psionic001 20 Nov: worked once, then not): a turn-back must be 1.5 numbers (5 deg), not 0.6, before it
    // counts as a stop, and a pass of the 2nd number counts only after most of a turn since the last one
    // (a wobble on the number's edge was counting as extra passes and scrambling the dial).
    const H = 1.5, mod = n => ((n % 100) + 100) % 100;
    const near = (a, b) => Math.min(mod(a - b), mod(b - a)) <= 1;
    const n1 = mod(Math.floor(p.n1 + 0.5)), n2 = mod(Math.floor(p.n2 + 0.5)), n3 = mod(Math.floor(p.n3 + 0.5));
    const num = Math.floor(u + 0.5);
    if (st.safeU === null) { st.safeU = u; st.safeExt = u; st.safeDir = 0; st.safeRun = 0; st.safeNum = num; st.safeVisU = null; return; }
    st.safeU = u;
    if (st.safeDir === 0) {
      if (Math.abs(u - st.safeExt) > H) { st.safeDir = Math.sign(u - st.safeExt); st.safeRun = Math.abs(u - st.safeExt); st.safeExt = u; }
    } else if ((u - st.safeExt) * st.safeDir > 0) {
      st.safeRun += Math.abs(u - st.safeExt); st.safeExt = u;
    } else if ((st.safeExt - u) * st.safeDir > H) {               // a stop and turn back, at safeExt
      const at = mod(Math.floor(st.safeExt + 0.5)), was = st.safeDir;
      if (st.safeStage === 0) {
        if (was > 0 && st.safeRun >= 300 - H && near(at, n1)) { st.safeStage = 1; st.safeVis = 0; st.safeVisU = null; }
      } else if (st.safeStage === 1 && was < 0 && st.safeVis === 2 && near(at, n2)) st.safeStage = 2;
      else { st.safeStage = 0; st.safeVis = 0; st.safeVisU = null; }   // wrong stop: scrambled
      st.safeDir = -was; st.safeRun = Math.abs(u - st.safeExt); st.safeExt = u;
    }
    for (let k = 0; k < 8 && st.safeNum !== num; k++) {          // every number passed, in order
      const d = Math.sign(num - st.safeNum);
      st.safeNum += d;
      const n = mod(st.safeNum);
      if (st.safeStage === 0 && d > 0 && n === n1 && st.safeRun >= 300 - H) pulseFire(st, 100, -d, cap);
      else if (st.safeStage === 1 && d < 0 && n === n2 && (st.safeVisU === null || st.safeVisU - u > 50)) {
        st.safeVis += 1; st.safeVisU = u; pulseFire(st, 100, -d, cap);
      }
      else if (st.safeStage === 2 && d > 0 && n === n3) { st.safeOpen = true; st.safeStage = 0; st.safeVis = 0; pulseFire(st, 100, -d, cap); }
    }
    if (st.safeNum !== num) st.safeNum = num;
  }

  // Drone Arm presets (v0.3, psionic001's idea): [arm mm, prop inches, thrust-to-weight, weight kg]
  const DRONES = { 1: [110, 5, 8, 0.65], 2: [160, 7, 5, 0.95], 3: [250, 10, 3.5, 3.0], 4: [650, 30, 2.2, 20] };
  // The virtual drone, scaled so its full motor authority equals U_REF at the knob (keeps its angular
  // acceleration and timing real; only the torque scale changes).
  function droneBody(p) {
    const d = DRONES[p.preset] || [p.arm, p.prop, p.twr, p.mass];
    const L = d[0] / 1000, prop = d[1], m = d[3], pl = p.payload;
    const twr = d[2] * m / (m + pl);                                   // payload eats thrust margin
    const alpha = Math.max(1, 0.5 * twr * 9.81 / L);                   // max roll acceleration, rad/s²
    const tauM = 0.012 * Math.pow(prop / 5, 1.3);                      // motor + prop spin-up lag, s
    const Jb = C.DRONE_U / alpha;
    const tp = C.DRONE_U * 0.4 * pl / Math.max(0.5, twr * (m + pl));   // off-centre payload: steady roll torque
    return { L, prop, twr, alpha, tauM, Jb, tp };
  }
  const droneGains = p => [p.p > 0 ? 0.01 * Math.pow(1000, p.p / 100) : 0,
                           p.i > 0 ? 0.01 * Math.pow(1000, p.i / 100) : 0,
                           p.d > 0 ? 0.001 * Math.pow(1000, p.d / 100) : 0];

  // 3 Dec: the rest zone [lo, hi] (rad from zero) a mode settles the knob into, or null (no pull back)
  function homeBand(id, p) {
    if (id === 'spring' || id === 'pid') return [0, 0];
    if (id === 'endstop') { const R = d2r(Math.max(0, p.range - p.cushion)); return [-R, R]; }   // inside the cushion
    if (id === 'magnet') return [-d2r(p.range), d2r(p.range)];   // past an end, the wall
    if (id === 'bungee') return [-d2r(p.slack), d2r(p.slack)];
    if (id === 'menu') return [0, (Math.round(p.n) - 1) * d2r(p.step)];
    return null;
  }

  function modeTorque(id, p, th, w, a, cap, st) {
    let T = 0, limited = false;
    switch (id) {
      case 'free': break;

      case 'setpos': {
        const Tm = (p.drag / 100) * 0.35 * cap;
        T = -Tm * Math.tanh(w / Math.max(0.4, Tm / C.C_STABLE));
        break;
      }

      case 'drag': {
        // v0.3 (psionic001, 19 Nov): built like Ratchet's nut, which he said is "almost perfectly" the drag he
        // wants. Grip = a steady hold at any speed (the nut); Amount = honey, thicker with speed, up to
        // the cap at ~10 rpm at 200 %. The viscosity is in software, so it isn't limited by the delay.
        const Tc = (p.grip / 100) * cap;
        const c = cap * Math.pow(p.amount / 200, 1.5) / C.HONEY_W_REF;
        if (!st) { T = honeySteady(w, Tc, c, cap); break; }
        T = honey(st, 'e', w, C.HONEY_K, Tc, c, cap, C.HONEY_W1_DRAG, C.HONEY_W2_DRAG, C.HONEY_KU_DRAG);       // v0.3.2: its own damper (settleDamp faded at speed)
        break;
      }

      case 'nonnewt': {
        // v0.3: cornflour (psionic001: "slow gentle stirs move a spoon through, fast gives instant almost solid
        // resistance"). The honey element with a viscosity that shoots up past the shock speed: slow = thin
        // fluid, fast = the fluid locks and you push on the stiff spring alone, i.e. nearly solid.
        const cb = cap * 0.3 * (p.base / 100) / C.HONEY_W_REF;
        const cj = Math.max(cb, cap * 3 * (p.thick / 100) / C.HONEY_W_REF);
        const vth = fromRpm(lerp(150, 15, p.shock / 100));
        let x = Math.pow(Math.abs(w) / vth, 4);
        if (st) { st.nx = Math.max(x, (st.nx || 0) * Math.exp(-C.DT / C.NN_RELAX_S)); x = st.nx; }  // stays thick a moment
        const c = cb + (cj - cb) * x / (1 + x);
        if (!st) { T = honeySteady(w, 0, c, cap); break; }
        T = honey(st, 'e', w, C.HONEY_K, 0, c, cap, C.HONEY_W1_DRAG, C.HONEY_W2_DRAG, C.HONEY_KU_DRAG);
        break;
      }

      case 'spring': {
        // Stiffness sets where the spring reaches full force: 5 turns (light) to 30° (heavy).
        // Past that it keeps pulling at the cap, however many turns you wind: it always unwinds to zero.
        let k = p.stiff > 0 ? cap / d2r(springFullDeg(p.stiff)) : 0;
        if (k > C.K_STABLE) { k = C.K_STABLE; limited = true; }
        const P = (p.preload / 100) * cap;                                  // carries it the last degrees home
        const pre = P * Math.tanh(th / Math.max(d2r(1.5), P / Math.max(C.K_STABLE - k, 0.5)));
        const c = Math.min(2 * 0.75 * Math.sqrt(k * C.J), C.C_STABLE);
        T = clamp(-k * th - pre, -cap, cap) - c * w;
        break;
      }

      case 'pid': {
        const [kp, ki] = pidGains(p);
        const kd = (p.d / 100) * 0.8 * C.C_STABLE;
        const iTerm = pidIntegrate(th, cap, st, kp, ki);   // v0.2.14: no wind-up while held
        const pT = -kp * th, dT = -kd * w;
        T = pT + iTerm + dT;
        if (st) st.pid = { p: pT, i: iTerm, d: dT };
        break;
      }

      case 'notch': {
        const s = d2r(p.step);
        let A = (p.depth / 100) * cap;
        const kmax = C.K_STABLE * s / TAU;
        if (A > kmax) { A = kmax; limited = true; }
        T = -A * Math.sin(TAU * th / s) - C.settleDamp(A * TAU / s, w) * w;
        detentClick(st, p.sharp, th / s, cap); T += pulseTorque(st);
        break;
      }

      case 'switch': {
        const s = TAU / p.n;
        let A = (p.snap / 100) * cap;
        // half the usual slope limit + a 40 rpm snap speed (see tick): at the full limit, or flung from far
        // away, it oscillated hands-off from 20 % cap or Snap 100 % (found 18 Nov; 480 cases now quiet)
        const shape = 2, kmax = 0.5 * C.K_STABLE * s * Math.tanh(shape) / (TAU * shape);
        if (A > kmax) { A = kmax; limited = true; }
        T = -A * Math.tanh(shape * Math.sin(TAU * th / s)) / Math.tanh(shape)
          - C.settleDamp(A * shape * TAU / (s * Math.tanh(shape)), w) * w;
        detentClick(st, p.sharp, th / s, cap); T += pulseTorque(st);
        break;
      }

      case 'endstop': {
        const R = d2r(p.range), W = (p.tension / 100) * cap;
        let cu = d2r(p.cushion);
        if (W > 0 && 1.5 * W / cu > C.K_STABLE) { cu = 1.5 * W / C.K_STABLE; limited = true; }
        const pen = Math.abs(th) - (R - cu);
        if (pen > 0) {
          const f = Math.min(1, Math.pow(pen / cu, 1.5));
          T = -Math.sign(th) * W * f;
          if (Math.sign(w) === Math.sign(th)) T -= 0.5 * C.C_STABLE * f * w;   // soak up the impact
          T -= C.settleDamp(1.5 * W / cu, w) * w;
          // Past the stop line the wall firms up to the full cap within 10°, whatever the tension,
          // so the stop always holds. Tension sets the feel on the way in.
          const past = Math.abs(th) - R;
          if (past > 0) T -= Math.sign(th) * (cap - W) * Math.min(1, past / d2r(10));
        }
        break;
      }

      case 'magnet': {
        // Inverted end stops (psionic001, 18 Nov): each end pulls the knob onto it, strongest at the end and
        // fading over 'reach'; the middle pushes you off to one side. Past each end, a firm wall holds it.
        th -= TAU * Math.floor((th + Math.PI) / TAU);       // v0.3.1: any number of turns, nearest magnet wins
        const R = d2r(p.range);
        let A = (p.pull / 100) * 0.6 * cap;
        let lam = d2r(p.reach) / 2;
        if (A > 0 && A / lam > C.K_STABLE) { lam = A / C.K_STABLE; limited = true; }
        const x = clamp(th, -R, R);
        // The magnets' pull fades to almost nothing mid-way, so friction could park the knob there
        // (psionic001, 18 Nov). So: the nearer magnet's pull PLUS a steady push (at least 0.05 N.m, above the
        // seal drag) everywhere outside the middle deadband. Inside the deadband: nothing, it may rest.
        const ax = Math.abs(x), D = Math.min(d2r(p.dead), 0.8 * R);
        // the wall can only be K_STABLE stiff, so the pull at the end is limited: it rests at most ~4 deg
        // past the end line (stronger pulls rested deep in the wall and oscillated at 50 % cap)
        const Fmax = C.K_STABLE * d2r(4);
        const Pf = A > 0 ? Math.min(Math.max(0.2 * cap, Math.min(0.05, 0.5 * cap)), 0.5 * Fmax) : 0;
        if (A + Pf > Fmax) { A = Math.max(0, Fmax - Pf); limited = true; }
        const xr = Math.max(d2r(1), (Pf + A * Math.exp(-(R - D) / lam)) / C.K_STABLE);
        T = ax > D ? Math.sign(x) * (A * Math.exp(-(R - ax) / lam) + Pf) * Math.tanh((ax - D) / xr) : 0;
        // ONE damping budget, kept under C_STABLE (stacking terms buzzed at 40 Hz in the simulator)
        const pen = Math.abs(th) - R;
        if (pen > 0) {
          const sg = Math.sign(th), cu = (A + Pf + cap) / C.K_STABLE;
          T -= sg * (A + Pf + cap) * Math.min(1, pen / cu) + 0.8 * C.C_STABLE * w;   // wall + impact soak
        } else {
          T -= 0.4 * C.C_STABLE * Math.exp(-(R - Math.abs(x)) / lam) * w;
        }
        break;
      }

      case 'ratchet': {
        // A ratchet spanner on a nut (psionic001, 18 Nov). The nut is a stick-slip anchor: a stiff spring
        // to an anchor that slides once the spring force reaches the nut tension. That feels the same
        // at any speed, even dead slow, and stays within K_STABLE (4 ms drive delay). Backing off, the
        // nut stays put and the pawl rides over the teeth: a ramp per tooth, measured back from the nut,
        // that drops sharply at each tooth. Position only (no speed term), so it can't pump energy in.
        // Moving forward past a tooth re-engages the pawl there: you are straight back on the nut.
        const dir = p.dir, s = d2r(p.step), K = C.K_STABLE;
        const turns = st ? st.nut / TAU : 0;
        const Tn = Math.min(cap, (p.tension / 100) * cap * (1 + (p.build / 100) * Math.min(turns / 3, 1)));
        let Ac = (p.click / 100) * 0.4 * Tn;                  // clicks always lighter than the nut
        if (Ac / s > K) { Ac = K * s; limited = true; }
        let tNut = 0, tClick = 0, slid = false;
        if (!st) {                                            // curve preview
          if (w * dir > 0) tNut = -dir * Tn;
          else { let ph = (-dir * th / s) % 1; if (ph < 0) ph += 1; tClick = dir * Ac * ph; }
        } else {
          if (st.anchor === null) { st.anchor = th; st.tooth = 0; }
          let e = th - st.anchor;
          if (dir * e > Tn / K) {
            const na = th - dir * Tn / K;
            st.nut += Math.abs(na - st.anchor); st.anchor = na; e = th - na;
            slid = true;
          }
          const d = -dir * e;                                 // how far backed off from the nut
          if (d > 0) {
            const k = Math.floor(d / s);
            if (k < st.tooth) { st.anchor = th; st.tooth = 0; e = 0; }   // pawl re-engages here
            else {
              if (k > st.tooth && p.sharp > 0) pulseFire(st, p.sharp, -dir, cap);   // a back-off click
              st.tooth = k; tClick = dir * Ac * (d / s - k);
            }
          } else st.tooth = 0;
          if (dir * e > 0) tNut = -K * e;
        }
        // damping only while the nut is stuck: a sliding nut feels the same at any speed
        T = tNut + tClick - (slid ? 0 : C.settleDamp(K, w) * w) + pulseTorque(st);
        break;
      }

      case 'texture': {
        const g = d2r(p.grain);
        let A = (p.rough / 100) * 0.6 * cap;
        if (2 * A / g > C.K_STABLE) { A = C.K_STABLE * g / 2; limited = true; }
        T = A * noise(th / g) * Math.tanh(Math.abs(w) / 0.3) - 0.02 * cap * Math.tanh(w / 0.3)
          - C.settleDamp(2 * A / g, w) * w;
        break;
      }

      case 'choc':
      case 'drawer':
      case 'flywheel': {
        const r = p.dia / 2000, Jv = id === 'drawer' ? p.mass * C.DRAWER_R * C.DRAWER_R : 0.5 * p.mass * r * r;
        if (!st) {           // curve preview: resistance felt when spinning up an idle wheel
          T = -Math.min(cap, 0.8 * C.C_STABLE * Math.abs(w)) * Math.sign(w);
          break;
        }
        if (Jv < 2e-5) { st.wv = w; T = 0; break; }
        // v0.3.1 (psionic001: the knob must match the wheel 1:1): the wheel is held to the knob by angle as well as
        // speed, so when the knob stops (its own friction or a hand), the wheel feels it and stops with it.
        if (st.wvAngle === null) st.wvAngle = th;
        const cpl = 0.5 * C.C_STABLE;
        let gap = st.wvAngle - th;
        if (Math.abs(C.FLY_KC * gap) > cap) { gap = Math.sign(gap) * cap / C.FLY_KC; st.wvAngle = th + gap; limited = true; }  // clutch slips, no fling
        let Tc = C.FLY_KC * gap + cpl * (st.wv - w);
        if (Math.abs(Tc) > cap) { Tc = Math.sign(Tc) * cap; limited = true; }
        // v0.3 (psionic001: "0 friction = the wheel keeps spinning until resisted by actual hand force"): the motor
        // also supplies the shaft's own seal/bearing drag (FLY_FF, measured ~0.03 N.m sliding), and the wheel
        // only feels the knob when the difference is more than that estimate could be wrong by (a hand).
        // Inside that band the wheel just coasts, so it can never gain energy by itself.
        // ...and fades out when something pushes on the knob harder than that (a hand): over-compensated
        // friction otherwise pumped a gripped knob into a 3 Hz wobble (round 1, v0.3.1)
        const ff = C.FLY_FF * Math.tanh(st.wv / 0.5) * clamp(3 - Math.abs(Tc) / C.FLY_DEADBAND, 0, 1);
        const dz = Math.sign(Tc) * Math.max(0, Math.abs(Tc) - C.FLY_DEADBAND);
        // (Chocolate Wheel: an axle friction that doesn't shrink with the cap and stops the wheel dead; the Flywheel's
        // fades at low speed, so at a 5 % cap a slow wheel crept on at ~1 rpm for over 10 s)
        const fr = id === 'choc' ? (p.fric / 100) * (C.CHOC_FRIC_NM * Math.tanh(st.wv / 0.2) + 0.0005 * st.wv)
          : (p.fric / 100) * (0.04 * cap * Math.tanh(st.wv / 0.5) + 0.0005 * st.wv);
        // the wheel's own damping against the knob (only ever slows the wheel; the knob doesn't feel it):
        // a gripped knob no longer has the wheel bouncing on its coupling for seconds (round 2, v0.3.1)
        // v0.3.2 (psionic001: "the knob should match the screen; at 0 friction it should run forever"): only with a
        // hand on it (coupling past the band). Before, the knob's own friction lag drained the wheel to a stop.
        // Chocolate Wheel (5 Dec): after a flick the light knob springs back off the wound coupling, and the Flywheel
        // rule read that as a hand and braked the wheel, losing ~70 % of the spin in 0.1 s. Here a hand only counts
        // when it brakes the wheel (or is already holding it) for ~20 ms; the spring-back pushes the other way.
        if (id === 'choc' || id === 'drawer') {     // (6 Dec: the drawer too: a shoved drawer must roll on)
          const f0 = st.fh || 0, h = (Tc * st.wv > 0 || f0 > C.CHOC_HAND_KEEP) ? clamp(Math.abs(Tc) / C.FLY_DEADBAND - 1, 0, 1) : 0;
          st.fh = h > f0 ? f0 + (h - f0) * (1 - Math.exp(-C.DT / C.CHOC_HAND_RISE_S)) : Math.max(h, f0 * Math.exp(-C.DT / C.CHOC_HAND_S));
        } else st.fh = Math.max(clamp(Math.abs(Tc) / C.FLY_DEADBAND - 1, 0, 1), (st.fh || 0) * Math.exp(-C.DT / C.FLY_HAND_S));
        const hand = st.fh;     // a hand was felt in the last ~0.5 s: the wheel locks to the knob
        const rv = st.wv - w, dmp = rv * st.wv > 0 ? hand * C.FLY_WD * Math.sqrt(C.FLY_KC * Jv) * Math.sign(rv) * Math.max(0, Math.abs(rv) - C.FLY_WD_DB * (1 - hand)) : 0;
        // Chocolate Wheel: the flap at the top (u = where the nearest peg is, clockwise from the flap's line).
        // 5 Dec (psionic001: "flips the wrong way when bouncing against it ... magnets towards the pins ... make it act
        // more like rubber, but don't stretch it"): a stiff rubber blade hanging at u = 0. A peg that reaches the
        // line starts to bend it the way the peg is going (flipS = that side); the bent blade only ever pushes the
        // peg BACK, harder the further it is bent, until the peg slips off its tip at CHOC_FLIP_DEG (the slap).
        // A peg that doesn't make it is pushed back to the line, giving back 'rubber' of the push, and the blade
        // hangs straight again behind it. Nothing pulls a peg in or flicks it on.
        let Tf = 0;
        if (id === 'choc') {
          const S = TAU / Math.max(1, Math.round(p.n)), Wf = d2r(C.CHOC_FLIP_DEG);
          const u = st.wvAngle - S * Math.round(st.wvAngle / S);
          if (st.flipU !== null) {
            const crossed = Math.abs(u) < Wf && Math.abs(st.flipU) < Wf && (u < 0) !== (st.flipU < 0);
            if (!st.flipS) { if (crossed) st.flipS = u < 0 ? -1 : 1; }                // reaches the blade
            else if (u * st.flipS < 0) st.flipS = 0;                                     // back past the line: straight again
            else if (Math.abs(u) >= Wf) {                                                // slips off the tip: the slap
              st.flipS = 0;
              if (p.click > 0) { pulseFire(st, 90, Math.sign(st.wv) || 1, cap); st.pulseA *= p.click / 100; }
            }
          }
          if (st.flipS) Tf = -st.flipS * (p.flip / 100) * C.CHOC_FLIP_NM * Math.min(1, Math.abs(u) / Wf) * (st.flipS * st.wv < 0 ? p.rubber / 100 : 1);
          st.flipU = u;
        }
        // Soft-Close Drawer (6 Dec): in the last 'zone' before closed, a one-way damper slows the drawer going shut
        // and a light spring draws it in, so it creeps the last bit at ~10 rpm however hard it was slammed
        if (id === 'drawer') {
          const Z = d2r(p.zone), c = (p.soft / 100) * Jv * C.DRAWER_DAMP;
          if (st.wvAngle > -Z && st.wvAngle < 0 && c > 0) Tf = c * C.DRAWER_CREEP - (st.wv > 0 ? c * st.wv : 0);
        }
        st.wv += C.DT * (-dz - fr - dmp + Tf) / Jv;
        st.wvAngle += st.wv * C.DT;
        if (id === 'drawer') {                         // the runners' stops: shut at 0, fully open at -travel
          const D = d2r(p.travel);
          if (st.wvAngle > 0) { if (st.wv > 1.5) pulseFire(st, 70, 1, cap), st.pulseA *= Math.min(1, st.wv / 15); st.wvAngle = 0; st.wv = Math.min(0, st.wv); }
          if (st.wvAngle < -D) { if (st.wv < -1.5) pulseFire(st, 60, -1, cap), st.pulseA *= Math.min(1, -st.wv / 10); st.wvAngle = -D; st.wv = Math.max(0, -0.1 * st.wv); }
        }
        T = clamp(Tc + ff, -cap, cap) + (id === 'choc' || id === 'drawer' ? pulseTorque(st) : 0);
        if (id === 'drawer') {
          // the knob's own momentum: a light drawer can't stop it through the coupling, so the soft-close damper and
          // the open stop's soak also act on the knob (one way only, 0.8 x C_STABLE at most)
          const D = d2r(p.travel), Z = d2r(p.zone);
          if (w > 0 && th > -Z && th < d2r(5)) T -= 0.8 * C.C_STABLE * (p.soft / 100) * w;
          if (th < -D) T -= 0.8 * C.C_STABLE * w;      // past the open stop: soak both ways (a yanked knob let go there rebounded at ~360 rpm)
        }
        break;
      }

      case 'drone': {
        // v0.3 Drone Arm (psionic001's idea): your hand holds one arm tip of a virtual drone through a stiff
        // coupling spring (within K_STABLE). The PID flies the drone, not the knob, inside the software
        // (no drive delay), with the drone's real timing: inertia, motor/prop spin-up lag and thrust limit.
        // So a 5-inch quad and a heavy-lift X8 need very different P, I and D, like the real ones.
        const B = droneBody(p), [kp, ki, kd] = droneGains(p), Kc = C.DRONE_KC;
        if (!st) { T = -Kc * kp / (Kc + kp) * th; break; }     // preview: what P alone holds against
        if (st.db === null) { st.db = th; st.dw = w; st.du = 0; st.di = 0; st.wlast = th; st.wprev = 0; st.wob = 0; st.wE = 0; }
        let Tcpl = Kc * (th - st.db) + C.DRONE_CD * C.C_STABLE * (w - st.dw);
        if (Math.abs(Tcpl) > cap) { Tcpl = Math.sign(Tcpl) * cap; limited = true; }
        const N = 4, h = C.DT / N;
        for (let i = 0; i < N; i++) {
          const err = -st.db;
          st.di = ki > 0 ? clamp(st.di + ki * err * h, -C.DRONE_U, C.DRONE_U) : 0;
          const ucmd = clamp(kp * err - kd * st.dw + st.di, -C.DRONE_U, C.DRONE_U);
          st.du += (ucmd - st.du) * h / B.tauM;
          st.dw += h * (st.du + Tcpl + B.tp - 0.002 * st.dw) / B.Jb;
          st.db += st.dw * h;
          st.wE += Tcpl * st.dw * h;                      // energy the hand put into the drone
        }
        if (Math.abs(st.db) > d2r(100) || !isFinite(st.db)) st.crash = 'tipped past 100°';
        // A wobble that keeps going (too much P, too little D) also counts as a crash: otherwise the
        // virtual drone would keep turning the knob with nobody touching it.
        // Each swing (reversal to reversal) is compared with the last: 4 swings in a row over 5 degrees
        // that don't shrink by at least 20 % = it isn't settling. (Round 4: small 1-5 degree wobbles count too.)
        const sgn = Math.sign(st.dw);
        if (sgn && st.wsg && sgn !== st.wsg) {
          // Round 4: a swing the hand pumped energy into is the hand's doing (someone waggling the arm),
          // not a wobble: it neither counts nor resets. Self-driven swings send energy out to the knob.
          const swing = Math.abs(st.db - st.wlast);
          if (!(st.wE > 0)) st.wob = swing > d2r(1) && swing >= 0.8 * st.wprev ? st.wob + 1 : 0;
          st.wprev = swing; st.wlast = st.db; st.wE = 0;
        }
        if (sgn) st.wsg = sgn;
        // big swings: 4 in a row; small ones (1 to 5 degrees) that never die out: 12 in a row (~2 s)
        if (st.wob >= 12 || (st.wob >= 4 && st.wprev > d2r(5))) st.crash = 'wobbled out of control (lower P or raise D)';
        st.pid = { p: -kp * st.db, i: st.di, d: -kd * st.dw, body: st.db, u: st.du };
        T = -Tcpl;
        break;
      }

      case 'menu': {
        // v0.3 Menu List (SmartKnob's classic): N positions in a row with a wall past each end.
        const sp = d2r(p.step), top = (Math.round(p.n) - 1) * sp;
        let A = (p.snap / 100) * cap;
        const shape = 2, kmax = 0.5 * C.K_STABLE * sp * Math.tanh(shape) / (TAU * shape);
        if (A > kmax) { A = kmax; limited = true; }
        const x = clamp(th, 0, top);
        T = -A * Math.tanh(shape * Math.sin(TAU * x / sp)) / Math.tanh(shape)
          - C.settleDamp(A * shape * TAU / (sp * Math.tanh(shape)), w) * w;
        const pen = th < 0 ? -th : th > top ? th - top : 0;
        if (pen > 0) {
          const Kw = (p.wall / 100) * C.K_STABLE;
          T -= Math.sign(th - x) * Math.min(cap, Kw * pen) + C.settleDamp(Kw, w) * w;
        }
        if (st) { st.menuIdx = Math.round(x / sp); detentClick(st, p.sharp, x / sp, cap); T += pulseTorque(st); }
        break;
      }

      case 'radio': {
        // v0.3 Radio Tuner: a multi-turn dial. Stations sit at uneven places and pull you in; between them,
        // a fine hiss of static that fades as you lock on.
        const sp = TAU / p.n, k0 = Math.round(th / sp);
        let d = null, kb = 0;
        for (let k = k0 - 1; k <= k0 + 1; k++) {
          const dk = th - (k + 0.35 * hash(k * 7.3 + 1.1)) * sp;
          if (d === null || Math.abs(dk) < Math.abs(d)) { d = dk; kb = k; }
        }
        const rr = d2r(p.reach);
        let A = (p.lock / 100) * 0.6 * cap;
        if (A * 1.6487 / rr > C.K_STABLE) { A = C.K_STABLE * rr / 1.6487; limited = true; }
        const u = d / rr;
        T = -A * u * Math.exp(0.5 - 0.5 * u * u);
        const g = d2r(0.8);
        let S = (p.hiss / 100) * 0.4 * cap;
        if (2 * S / g > C.K_STABLE) { S = C.K_STABLE * g / 2; limited = true; }
        T += S * (1 - Math.exp(-u * u)) * noise(th / g) * Math.tanh(Math.abs(w) / 0.3)
          - C.settleDamp(Math.max(A * 1.6487 / rr, 2 * S / g), w) * w;
        if (st) st.station = kb;
        break;
      }

      case 'latch': {
        // Push Latch (6 Dec): a push-push catch. th > 0 = door pushed in past closed. The ejector spring pushes the
        // door out wherever the plunger touches it (th > -out), stronger when compressed, and fades as the door moves
        // out faster (never flings it: the fade's slope is kept under C_STABLE). Latched: a wall at +3° holds the
        // door in against the spring. Bottoming out at 'push' (a firm stop) toggles the catch, once per push.
        const O = d2r(p.out), Pp = d2r(p.push), Lp = d2r(3), Kw = 0.8 * C.K_STABLE;
        // (at least ~0.06 N.m, so even a 5 % cap pops the door out past the shaft's own friction)
        const F = p.spring > 0 ? Math.max((p.spring / 100) * 0.25 * cap, Math.min(0.06, 0.5 * cap)) : 0;   // gentle: a hand must win
        let latched = false;
        if (st) {
          if (st.latch === null) { st.latch = th > -d2r(5); st.lArm = true; }
          // re-armed only once the door has settled back (latched) or popped out (open) for 0.12 s: a door let go
          // at the bottom bounced off the catch, came back to the bottom and toggled again
          st.lT = (st.latch ? th < Lp + d2r(4) : th < -d2r(5)) ? st.lT + C.DT : 0;
          if (!st.lArm && st.lT >= 0.12) st.lArm = true;
          if (st.lArm && th >= Pp - d2r(1.5)) {
            st.latch = !st.latch; st.lArm = false;
            if (p.click > 0) { pulseFire(st, 85, -1, cap); st.pulseA *= p.click / 100; }
          }
          latched = st.latch;
        }
        if (th > -O && F > 0) {
          const vmax = Math.max(C.LATCH_VMAX, F / (0.8 * C.C_STABLE)), comp = clamp((th + O) / (O + Pp), 0, 1);
          T -= F * (0.35 + 0.65 * comp) * clamp(1 + w / vmax, 0, 1);
        }
        if (latched && th < Lp) T += Math.min(cap, Kw * (Lp - th)) - (w < 0 ? 0.5 * C.C_STABLE * w : 0);
        if (th > Pp) T -= Kw * (th - Pp) + (w > 0 ? 0.5 * C.C_STABLE * w : 0);
        if (th < -O) T -= 0.3 * C.C_STABLE * w;          // the open door: a little hinge drag
        if (st) T += pulseTorque(st);
        break;
      }

      case 'bungee': {
        // v0.3 Bungee: slack in the middle, then a cord that gets firmer the further you stretch it.
        const S = d2r(p.slack), F = (p.strength / 100) * cap;
        let L = d2r(p.stretch);
        if (F > 0 && 2 * F / L > C.K_STABLE) { L = 2 * F / C.K_STABLE; limited = true; }
        const pen = Math.abs(th) - S;
        if (pen > 0 && F > 0) {
          const f = Math.min(1, Math.pow(pen / L, 2));
          T = -Math.sign(th) * F * f - C.settleDamp(2 * F / L * Math.min(1, pen / L), w) * w;
        }
        break;
      }

      case 'backlash': {
        // v0.3 Gear Backlash: a loose gear train. Free play, then the teeth meet and you drive the load
        // (the honey element: a grip and a viscous drag). Every change of direction crosses the play again.
        const b = d2r(p.play) / 2, Tc = (p.load / 100) * cap;
        // v0.3.3 (psionic001: "Load drag isn't noticeable when we move the slider"): linear and twice as strong
        // (was cap x (visc/100)^1.5: 30 % gave 0.16 cap per rad/s, lost under the grip at hand speeds).
        const c = 2 * cap * (p.visc / 100) / C.HONEY_W_REF;
        if (!st) { T = honeySteady(w, Tc, c, cap); break; }
        if (st.ga === null) st.ga = th;
        const rel = th - st.ga;
        if (Math.abs(rel) > b) {
          const sg = Math.sign(rel), raw = rel - sg * b;
          // v0.3.3 clack: the honey spring can only be ~2 N.m/rad with the 4 ms delay (stiffer swung by itself),
          // so the teeth meeting gets an open-loop tick (a click doublet, no net push) scaled by the impact speed.
          if (!st.gc) {
            st.gc = 1;
            if (Math.abs(w) > C.CLACK_W0) { pulseFire(st, 100, Math.sign(w), cap); st.pulseA = cap * C.CLACK_A * Math.min(1, Math.abs(w) / C.CLACK_W1); }
          }
          T = honey(st, 'e', (raw - (st.e || 0)) / C.DT, C.HONEY_K, Tc, c, cap);
          st.ga = th - st.e - sg * b;                     // the load moved as far as the fluid let it
          T -= C.settleDamp(C.HONEY_K, w) * w;
        } else {
          st.e = 0;
          if (Math.abs(rel) < 0.5 * b) st.gc = 0;         // re-armed once back in the middle half of the play
        }
        T += pulseTorque(st);
        break;
      }

      case 'safe': {
        // v0.3.1 Safe Dial (psionic001, 19 Nov): a real combination lock, 100 numbers a turn (see safeStep).
        // Click strength spans the whole usable range (it used to hit the stability limit at ~35 %).
        const sp = TAU / 100;
        const A = (p.click / 100) * Math.min(0.6 * cap, C.K_STABLE * sp / TAU);
        if (st && st.safeOpen) { T = -0.02 * cap * Math.tanh(w / 0.3); break; }
        T = -A * Math.sin(TAU * th / sp) - C.settleDamp(A * TAU / sp, w) * w;
        if (st) { safeStep(st, p, th / sp, cap); T += pulseTorque(st); }
        break;
      }

      case 'clock': {
        const now = st ? st.now : 0, deg = d2r(6);
        let tgt, wt = 0;
        if (p.style === 1) { tgt = deg * now; wt = deg; }
        else {
          const n = Math.floor(now), s = Math.min((now - n) / C.TICK_S, 1);
          tgt = deg * (n + s * s * (3 - 2 * s));
          if (s < 1) wt = deg * 6 * s * (1 - s) / C.TICK_S;
          if (st) {
            if (st.clkN !== null && n !== st.clkN && p.click > 0 && !st.fcatch) { pulseFire(st, 100, 1, cap); st.pulseA *= p.click / 100; }   // 5 Dec: louder, sized to the cap (0.8 x cap at 100 %)
            st.clkN = n;
          }
        }
        // 5 Dec: holds the hand on the right second with up to Power; push it on or hold it back and it returns
        // there: a spring to the right second, full Power from CLOCK_FULL_DEG off. A knob let go far off time
        // springs back like Spring mode does (the normal speed limit in tick(); 120-240 rpm peak through the 4 ms
        // delay at a 50 % cap, as Spring at full stiffness let go from 30 deg). No tick while it is off time.
        const e = wrapPi(th - tgt), F = Math.min((p.power / 100) * C.RATED_NM, cap);
        let k = F / d2r(C.CLOCK_FULL_DEG);
        if (k > C.FOLLOW_K) { k = C.FOLLOW_K; limited = true; }      // K_STABLE rang at 25 Hz once let go
        const c = Math.min(2 * 0.7 * Math.sqrt(k * C.J), C.C_STABLE);
        // 5 Dec: at the start the spring's anchor st.fx walks from where the knob is to the right second at
        // FOLLOW_RPM (half a turn a second), never more than the full-Power stretch ahead of the knob
        let x = th - e;
        if (st) {
          if (st.fx === null) { st.fx = th; st.fwalk = true; }
          if (st.fwalk) {
            const d = wrapPi(tgt - st.fx), lim = fromRpm(C.FOLLOW_RPM) * C.DT, E = k > 0 ? F / k : 0;
            if (Math.abs(d) <= lim) st.fwalk = false;
            x = st.fx + clamp(d, -lim, lim);
            x = d > 0 ? Math.min(x, th + E) : Math.max(x, th - E);
          }
          st.fx = x;
        }
        T = clamp(-k * (th - x) - c * (w - wt), -F, F) + Math.min(F, C.FLY_FF) * Math.tanh(wt / 0.1) + pulseTorque(st);
        if (st) { st.fcatch = Math.abs(e) > d2r(3); st.ftgt = th - e; st.flim = C.FOLLOW_RPM; }
        break;
      }

      case 'metro': {
        // the arm never swings faster than METRO_RPM: at a fast tempo the swing gets smaller (200 bpm: ±34 deg)
        const now = st ? st.now : 0, f = p.bpm / 60, ph = now * f, A = Math.min(d2r(p.swing), fromRpm(C.METRO_RPM) / (Math.PI * f));
        const tgt = -A * Math.cos(Math.PI * ph), wt = A * Math.PI * f * Math.sin(Math.PI * ph);
        if (st) {
          const n = Math.floor(ph);
          if (st.beatN !== null && n !== st.beatN && p.click > 0 && !st.fcatch) {
            // 5 Dec: a knock at each end of the swing, its own size (not tied to Strength): sharp 100 % click 50 %
            // = 0.4 x cap for 2 ms on the first beat of the bar, half that on the others
            pulseFire(st, p.sharp, tgt > 0 ? -1 : 1, cap);
            st.pulseA *= (p.click / 100) * (n % Math.max(1, Math.round(p.beats)) === 0 ? 1 : 0.7);   // 5 Dec: louder
          }
          st.beatN = n;
        }
        const r = follow(p, th, tgt, wt, w, cap, st, false);
        T = r.T + pulseTorque(st); limited = r.limited;
        if (st) { st.ftgt = tgt; st.flim = Math.max(C.FOLLOW_RPM, 1.8 * toRpm(A * Math.PI * f)); }
        break;
      }

      case 'pair':
        // v0.4.0: the torque comes from the Pair class (it needs both knobs). Curves: nothing to draw.
        T = st ? (st.pairT || 0) : 0;
        break;
    }
    return { T, limited };
  }

  // ---------------------------------------------------------------------------
  // v0.4.0 Two knob demo (psionic001, 2 Dec 2026). Two Controllers, one per knob, each keeping every one of
  // its own safety rules (touch gate, ramp, speed governor, overspeed, oscillation cut, cap). The Pair sets
  // the 'pair' torque of each from both knobs, and ties their states together:
  //   - ENABLE on one enables both; any stop (or fault) on one stops both;
  //   - turning EITHER knob 1 degree arms both (in a linked demo the other knob is meant to move);
  //   - a torque cut (oscillation) on one cuts both.
  // Linked shaft: a virtual spring + damper between angle B and g x angle A, g = +-1/ratio. B gets the force,
  // A gets g times it (power in = power out), so at 4:1 A turns easily and B pushes 4x harder. The spring
  // slips (like a clutch) past 'Slips after', so a held knob never winds up a big stored twist. While the
  // pair is not active the offset tracks the knobs, so arming never snaps either knob to the other.
  // Two-key launch: each knob is a spring-loaded key with an end stop at 'Key turn'; it clicks into the
  // stop near the end. Both in within 'Turn both within' = LAUNCH; one alone for longer = FAIL (buzz, both
  // keys pushed back). Turn both back to start again.
  const PAIR_KMAX = 1.2;              // N.m/rad at knob B at 100 % stiffness. Two delayed motors pushing the
                                      // DIFFERENCE between the knobs: 2-3 rang in the simulator (pair_study sweep,
                                      // 2 Dec); 1.2 with 0.2 x C_STABLE damping stays quiet at 4, 5 and 6 ms delay
  const PAIR_DFRAC = 0.2;
  const KEY_IN = 0.85, KEY_OUT = 0.6, KEY_RESET = 0.3;    // fractions of the key turn
  const KEY_MIN_NM = 0.06;            // the bench knob sticks below ~0.045 N.m (SimMotor.F_STATIC)
  const KEY_BACK_DEG = 3;            // the key's back stop, degrees below rest
  const FAIL_S = 0.4, FAIL_HZ = 60;   // failure buzz
  const en = s => s === 'waiting' || s === 'active';
  // Gearbox help for the fast knob (A). At N:1 a hand on B feels A's friction and lag N times over (8:1:
  // 0.4-0.75 N.m, simulator 2 Dec). Moving: cancel part of A's kinetic friction (0.02 of 0.03, so A never
  // coasts by itself); plus one-sided speed matching in Pair.tick. Result 8:1: 0.11-0.19 N.m. (A 'still' help
  // over the stiction added nothing and made A heavier to hold against a held B, so it is not used.)
  const PAIR_FC = 0.02, PAIR_FC_W = 2;
  const PAIR_VFF = 0.6;    // x C_STABLE; 1.0 started to ring
  const PAIR_TOP = 0.6;    // 5 Dec: the gear's top speed at A, x the overspeed trip
  const PAIR_LIM_X = 1.15; // A may be driven to this x the speed B asks for
  const PAIR_TOP_D = 1.0;  // x C_STABLE: drag on B above the gear's top speed
  const PAIR_LEAD_DEG = 1; // B counts as leading once the link is twisted this far ahead of A (at B)
  function fricAssist(T, w) {
    return clamp(Math.abs(w) / PAIR_FC_W, 0, 1) * PAIR_FC * Math.sign(w);
  }
  const TUG_SLIP = 90, TUG_PAUSE_S = 1.5;          // tug of war: rope slip (deg), pause after a win (s)
  const SURG_HIST = 256, SURG_SLIP = 90;           // remote surgery: delay buffer (ms), link slip (deg)
  const SAFE2_HOLD_S = 0.6, SAFE2_OPEN_S = 5;      // two-person safe: rest on the number, stays open
  // (2 Dec, round 2) tug of war handicap: the helped player gets a lighter gear, at most 4:1 (like the tested
  // gearbox); surgery notch half-width; geared safe: slipping clutch between the dials
  const TUG_HCAP_MAX = 0.75;
  const SURG_NOTCH_DEG = 6;
  const SURG_ZONE_DEG = 50;                        // 5 Dec: the wall / sponge block's width (drawn red / amber)
  const SAFE2_GEAR_SLIP = 10, SAFE2_GEAR_STIFF = 40;
  const SAFE2_CLICK_SHARP = 20, SAFE2_CLICK_A = 0.5;   // 5 Dec: soft number click (6 ms, 0.2 x cap at 100 %)

  function keyTorque(x, w, p, cap, held, failed) {
    const K0 = d2r(p.key), xin = KEY_IN * K0;
    const base = (p.spring / 100) * 0.6 * cap;
    let T;
    if (held && !failed) T = 0.3 * base;                                  // clicked in: pulled into the stop
    else {                                                                // spring back to rest; never weaker
      const want = base * (failed ? 1 : (0.35 + 0.65 * clamp(x / xin, 0, 1)));   // than the motor's
      T = -Math.min(0.9 * cap, Math.max(KEY_MIN_NM, want));              // stiction, or a key sticks at a low cap
    }
    if (x > K0) T -= C.K_STABLE * (x - K0);                              // end stop
    const back = -d2r(KEY_BACK_DEG);
    if (x < back) T += C.K_STABLE * (back - x);                          // back stop
    T -= 0.3 * C.C_STABLE * w;                                           // a little settle
    return clamp(T, -cap, cap);
  }

  // ---------------------------------------------------------------------------
  // v0.6.0 Games (psionic001, 5 Dec 2026). The game itself (marble, ball, lander...) runs on the screen; it
  // sends each knob a FEEL made of these few parts, and this 1 kHz law plays it with every safety rule as usual
  // (touch gate, ramp, speed governor, overspeed, oscillation cut, cap). The screen sees the knobs ~60 times a
  // second, so springs, walls and drag are played here at 1 kHz; impacts arrive as one-shot taps ~20-40 ms late.
  //   k    spring towards x0 (rad from zero), in cap per rad (stiffness never over 0.8 x K_STABLE)
  //   c    damping towards speed v0 (rad/s), x C_STABLE (0..1)
  //   f    sliding drag, x cap (0..1)
  //   lo, hi  hard walls (rad from zero, null = none), wk x K_STABLE (0..1)
  //   bias constant push, x cap (-0.6..0.6)
  //   det  detents per turn (0 = none), detA depth x cap, detS click sharpness (0 = no click)
  //   tap  a counter: each new value fires one click pulse (tapA x cap at most 1, sharpness tapS, way tapD)
  //   bz   a counter: each new value starts a buzz (bzA x cap at most 0.3, bzHz, bzMs at most 600 ms)
  //   rum  continuous rumble, x the Sing limit (SING_MAX_FRACTION x cap), at rumHz
  const GAME_ZERO = { k: 0, x0: 0, v0: 0, c: 0, f: 0, lo: null, hi: null, wk: 0.8, bias: 0, det: 0, detA: 0, detS: 0,
                      tap: 0, tapA: 0, tapS: 80, tapD: 1, bz: 0, bzA: 0, bzHz: 60, bzMs: 0, rum: 0, rumHz: 60 };
  const fin = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
  function gameSanitize(m, old) {
    const o = Object.assign({}, old || GAME_ZERO), n = (k, lo, hi) => { if (m && k in m) o[k] = clamp(fin(m[k], o[k]), lo, hi); };
    if (!m || typeof m !== 'object') return o;
    n('k', 0, 20); n('x0', -1e4, 1e4); n('v0', -50, 50); n('c', 0, 1); n('f', 0, 1); n('wk', 0, 1); n('bias', -0.6, 0.6);
    n('det', 0, 360); o.det = Math.round(o.det); n('detA', 0, 1); n('detS', 0, 100);
    n('tap', -1e9, 1e9); n('tapA', 0, 1); n('tapS', 0, 100); n('tapD', -1, 1); o.tapD = o.tapD < 0 ? -1 : 1;
    n('bz', -1e9, 1e9); n('bzA', 0, 0.3); n('bzHz', 20, 200); n('bzMs', 0, 600);
    n('rum', 0, 1); n('rumHz', 30, C.SING_MAX_HZ);
    for (const k of ['lo', 'hi']) if (m && k in m) o[k] = m[k] === null ? null : clamp(fin(m[k], 0), -1e4, 1e4);
    return o;
  }
  function gameTorque(g, gs, th, w, cap, st, t, live) {
    let T = 0, K = g.k * cap;
    if (K > 0.8 * C.K_STABLE) K = 0.8 * C.K_STABLE;
    if (K > 0) T -= K * (th - g.x0);
    if (g.c > 0) T -= g.c * C.C_STABLE * (w - g.v0);
    // (5 Dec, games study) the drag's slope at standstill (f x cap / w0) is kept under 0.8 x C_STABLE: steeper,
    // it is too much damping for the 4 ms loop and a released knob chatters (oscillation cut at 50 % cap)
    if (g.f > 0) T -= g.f * cap * Math.tanh(w / Math.max(0.3, g.f * cap / (0.8 * C.C_STABLE)));
    const kw = g.wk * C.K_STABLE;
    if (g.hi !== null && th > g.hi) T -= kw * (th - g.hi) + 0.3 * C.C_STABLE * w;
    if (g.lo !== null && th < g.lo) T -= kw * (th - g.lo) + 0.3 * C.C_STABLE * w;
    T += g.bias * cap;
    if (g.det > 0) {
      // detents never make the total stiffness (spring + detent) more than K_STABLE
      const s = TAU / g.det, A = Math.min(g.detA * cap, Math.max(0, C.K_STABLE - Math.max(0, K)) * s / TAU);
      T += -A * Math.sin(TAU * th / s) - C.settleDamp(A * TAU / s, w) * w;
      if (live && g.detS > 0) detentClick(st, g.detS, th / s, cap);
    }
    if (g.tap !== gs.tap) {
      if (gs.tap !== null && live && g.tapA > 0) { pulseFire(st, g.tapS, g.tapD, cap); st.pulseA *= g.tapA; }
      gs.tap = g.tap;
    }
    if (g.bz !== gs.bz) { if (gs.bz !== null && live) { gs.bzT0 = t; gs.bzEnd = t + g.bzMs / 1000; } gs.bz = g.bz; }
    if (live && t < gs.bzEnd) T += g.bzA * cap * Math.sin(TAU * g.bzHz * (t - gs.bzT0));
    // (5 Dec, games study) a rumble never swings a free knob faster than ~10 rpm (J w x 1.05 rad/s): stronger, a
    // lightly held knob shakes past the oscillation cut's 15 rpm and the torque is cut after 1.5 s of engine rumble
    if (live && g.rum > 0) T += Math.min(g.rum * C.SING_MAX_FRACTION * cap, C.J * TAU * g.rumHz * 1.05) * Math.sin(TAU * g.rumHz * t);
    return clamp(T, -cap, cap) + pulseTorque(st);
  }

  class Pair {
    constructor(a, b) {
      this.a = a; this.b = b;
      this.ps = { off: 0, phase: 'reset', inA: false, inB: false, tA: 0, tB: 0, failT: -99, launchT: -99,
                  dt: 0, launches: 0, fails: 0, buzz: 0, g: null, err: 0,
                  free: false,                                                   // ZERO BOTH: unlocked
                  tug: 'play', r0A: 0, r0B: 0, rope: 0, winsA: 0, winsB: 0, winner: '', wonT: -99,
                  hA: null, hB: null, hi: 0,                                     // surgery delay buffer
                  sp: 'A', holdT: 0, openT: -99, opens: 0, scrambles: 0, iA: null, iB: null, rearm: false,
                  gA: gameSanitize(null), gB: gameSanitize(null),                 // v0.6.0 Games: each knob's feel
                  gsA: { tap: null, bz: null, bzT0: 0, bzEnd: -1 }, gsB: { tap: null, bz: null, bzT0: 0, bzEnd: -1 } };
      this.prevA = a.state; this.prevB = b.state;
    }
    // Settings come from knob A's controller (one Safety panel, one set of sliders).
    copySettings() {
      const a = this.a, b = this.b;
      b.capUnlocked = a.capUnlocked; b.capPct = a.capPct; b.tripRpm = a.tripRpm; b.selfRpm = a.selfRpm;
      b.params.pair = a.params.pair;
      // (3 Dec, psionic001: "single motor features are not working" with two drives on the cable) a one-knob
      // mode runs on knob A only; knob B stays in Free (no torque)
      const bm = a.mode === 'pair' ? 'pair' : 'free';
      if (b.mode !== bm) b.setMode(bm);
    }
    // ZERO BOTH (psionic001, 2 Dec: "needs to unlock both and allow turning to the set position, then press to
    // lock/sync them again"): setFree(true) takes all torque off both knobs; setZero() then takes both zeros
    // where the knobs are now and locks them again.
    setZero() {
      this.a.setZero(); this.b.setZero();
      const ps = this.ps;
      ps.off = 0; ps.phase = 'reset'; ps.free = false; ps.g = null; ps.err = 0;
      ps.tug = 'play'; ps.r0A = 0; ps.r0B = 0; ps.rope = 0; ps.hA = null; ps.sp = 'A'; ps.holdT = this.a.time; ps.rearm = false;
    }
    setFree(on) { this.ps.free = !!on; }
    // v0.6.0 Games: the screen's new feel for knob A and/or B ({ A: {...}, B: {...} }, any parts left out keep their
    // value); reset: true first puts both back to no feel at all
    setGame(m) {
      const ps = this.ps;
      if (!m || typeof m !== 'object') return;
      if (m.reset) { ps.gA = gameSanitize(null); ps.gB = gameSanitize(null); }
      if (m.A) ps.gA = gameSanitize(m.A, ps.gA);
      if (m.B) ps.gB = gameSanitize(m.B, ps.gB);
    }
    // spring + damper between angle B and g x angle A; slips past slipDeg; re-anchors (no snap) when it arms
    // or g changes, keeping any twist already held
    _link(thA, thB, g, slipDeg, stiff, live, capA, capB) {
      const a = this.a, b = this.b, ps = this.ps;
      if (!live || ps.g !== g) ps.off = thB - g * thA - (live && ps.g !== null ? (ps.err || 0) : 0);
      ps.g = live ? g : null;
      let e = thB - g * thA - ps.off;
      const slip = d2r(slipDeg);
      if (e > slip) { ps.off += e - slip; e = slip; } else if (e < -slip) { ps.off += e + slip; e = -slip; }
      const K = PAIR_KMAX * stiff / 100;
      const D = PAIR_DFRAC * C.C_STABLE;
      const TB = clamp(-(K * e + D * (b.w - g * a.w)), -capB, capB);
      const TA = clamp(-g * TB, -capA, capA);
      ps.err = e;
      return [TA, TB];
    }
    _sync() {
      const a = this.a, b = this.b;
      for (const [x, y, px, nx] of [[a, b, this.prevA, 'A'], [b, a, this.prevB, 'B']]) {
        if (!en(px) && en(x.state) && !en(y.state)) y.enable();
        if (en(px) && !en(x.state) && en(y.state)) y.stop(x.stopReason ? 'Knob ' + nx + ': ' + x.stopReason : '');
      }
      this.prevA = a.state; this.prevB = b.state;
    }
    /** One 1 kHz cycle for both knobs. Returns [unitsA, unitsB]. */
    tick(countsA, countsB) {
      const a = this.a, b = this.b, ps = this.ps, p = a.params.pair;
      this.copySettings();
      this._sync();
      const cpr = C.COUNTS_PER_REV;
      const thA = a.prevTheta === null ? 0 : countsA * TAU / cpr - a.zero;
      const thB = b.prevTheta === null ? 0 : countsB * TAU / cpr - b.zero;
      const capA = a.capNm(), capB = b.capNm();
      const live = a.state === 'active' && b.state === 'active';
      let TA = 0, TB = 0;
      a.st.pairLim = 0; b.st.pairLim = 0;
      const t = a.time;
      if (ps.free || a.mode !== 'pair') {
        ps.g = null; ps.err = 0;                   // unlocked (or a one-knob mode on knob A): no pair torque
      } else if (p.kind === 0) {
        const g = (p.reverse ? -1 : 1) / Math.max(1, p.ratio);
        [TA, TB] = this._link(thA, thB, g, p.slip, p.stiff, live, capA, capB);
        if (p.ratio > 1) {
          // plus speed matching, one-sided: A is pulled up to the speed a hand on B asks for, only while B leads
          // (nothing when B follows A, or is held)
          // 5 Dec (psionic001, 6:1 at an 82 % cap: "the faster motor overspeeds", A "wants to jump itself ahead"): the
          // gear has a top speed, PAIR_TOP x the trip at A. A is never driven past it, and a hand on B that asks
          // for more feels the gearbox top out (drag on B).
          const top = fromRpm(PAIR_TOP * a.tripRpm);
          // The help (speed matching, friction help) only while B really leads: the link is twisted ahead in B's
          // direction of travel. Before, B coasting on after a hand on A slowed counted as 'B leads' and pushed A
          // on, and the friction help made A feel as if it drove itself.
          const bLeads = ps.err * Math.sign(b.w) > d2r(PAIR_LEAD_DEG);
          const vA = clamp(b.w / g, -top, top), lead = bLeads && vA * (vA - a.w) > 0 ? PAIR_VFF * C.C_STABLE * (vA - a.w) : 0;
          TA = clamp(TA + (bLeads ? fricAssist(TA, a.w) : 0) + lead, -capA, capA);
          a.st.pairLim = Math.min(Math.abs(toRpm(b.w)) * Math.max(1, p.ratio) * PAIR_LIM_X, PAIR_TOP * a.tripRpm);
          const over = Math.abs(b.w) - top * Math.abs(g);
          if (over > 0) TB = clamp(TB - PAIR_TOP_D * C.C_STABLE * over * Math.sign(b.w), -capB, capB);
        }
      } else if (p.kind === 2) {
        // Tug of war: a rope between two people who both turn clockwise to pull. The rope is a spring on
        // x = sA.thA + sB.thB; each knob feels its share s of the pull. Handicap (psionic001, 2 Dec): the helped
        // player's s = 1 - handicap, a lighter gear: they push less hard for the same pull but turn further
        // (passive, like the gearbox). Rope position = half the difference of the weighted turns since the
        // round began; past the line = a win. Handshake: the same rope, no line, no score.
        const h = clamp(p.hcap / 100, 0, TUG_HCAP_MAX);
        const sA = p.hfor ? 1 : 1 - h, sB = p.hfor ? 1 - h : 1;
        const shake = p.tmode === 1;
        if (!live || (ps.tug === 'won' && (shake || t - ps.wonT > TUG_PAUSE_S))) {
          ps.tug = 'play'; ps.r0A = thA; ps.r0B = thB; ps.g = null;
        }
        ps.rope = (sA * (thA - ps.r0A) - sB * (thB - ps.r0B)) / 2;
        if (ps.tug === 'play') {
          const x = sA * thA + sB * thB, key = sA + 2 * sB;
          if (!live || ps.g !== key) ps.off = x - (live && ps.g !== null ? (ps.err || 0) : 0);
          ps.g = live ? key : null;
          let e = x - ps.off;
          const slip = d2r(TUG_SLIP);
          if (e > slip) { ps.off += e - slip; e = slip; } else if (e < -slip) { ps.off += e + slip; e = -slip; }
          const F = -(PAIR_KMAX * p.stiff / 100 * e + PAIR_DFRAC * C.C_STABLE * (sA * a.w + sB * b.w));
          TA = clamp(sA * F, -capA, capA); TB = clamp(sB * F, -capB, capB);
          ps.err = e;
          // the helped knob turns 1/s times as fast as the other: let its speed governor allow that
          if (h > 0) {
            if (p.hfor) b.st.pairLim = Math.abs(toRpm(a.w)) / sB * 1.15;
            else a.st.pairLim = Math.abs(toRpm(b.w)) / sA * 1.15;
          }
          if (live && !shake && Math.abs(ps.rope) >= d2r(p.line)) {
            ps.tug = 'won'; ps.wonT = t; ps.winner = ps.rope > 0 ? 'A' : 'B';
            if (ps.rope > 0) ps.winsA++; else ps.winsB++;
          }
        } else {
          ps.g = null; ps.err = 0;
          const buzz = t - ps.wonT < FAIL_S ? 0.15 * Math.sin(TAU * FAIL_HZ * (t - ps.wonT)) : 0;
          TA = ps.winner === 'B' ? buzz * capA : 0;
          TB = ps.winner === 'A' ? buzz * capB : 0;
        }
      } else if (p.kind === 3) {
        // Remote surgery: knob B (the robot) follows knob A (your hand) through a spring, and A feels B's
        // spring back. Each side sees the other 'delay' ms late. Only B can touch the obstacle.
        ps.g = null;
        const N = SURG_HIST, d = Math.min(N - 1, Math.max(0, Math.round(p.delay)));
        if (!ps.hA || !live) {
          ps.hA = new Array(N).fill(thA); ps.hB = new Array(N).fill(thB); ps.hi = 0; ps.off = thB - thA;
        }
        ps.hi = (ps.hi + 1) % N; ps.hA[ps.hi] = thA; ps.hB[ps.hi] = thB;
        const j = (ps.hi - d + N) % N, aD = ps.hA[j], bD = ps.hB[j];
        let eB = thB - aD - ps.off;
        const slip = d2r(SURG_SLIP);
        if (eB > slip) { ps.off += eB - slip; eB = slip; } else if (eB < -slip) { ps.off += eB + slip; eB = -slip; }
        const eA = thA - (bD - ps.off);
        const K = PAIR_KMAX * p.stiff / 100, Dl = PAIR_DFRAC * C.C_STABLE;
        TB = -K * eB - Dl * b.w;
        TA = -K * eA - Dl * a.w;
        const W = d2r(p.wall);
        if (p.obst === 2) {                        // notch: a small groove at 'Obstacle at' that B drops into
          const wn = d2r(SURG_NOTCH_DEG), u = thB - W;
          if (Math.abs(u) < wn) TB -= Math.min(0.5 * capB, 0.25 * C.K_STABLE * wn) * Math.sin(Math.PI * u / wn) + 0.3 * C.C_STABLE * b.w;
        } else {
          // 5 Dec (psionic001: "the robot's wall should be solid on both ends. Currently I can turn anticlock and make the
          // robot end drive through the red zone"): the obstacle is a block from W to W + SURG_ZONE_DEG, solid from
          // both sides, so B lives between W + SURG_ZONE_DEG - 360 and W
          const lo = W + d2r(SURG_ZONE_DEG) - TAU, k = (p.obst ? 0.08 : 0.8) * C.K_STABLE;
          if (thB > W) TB -= k * (thB - W) + 0.3 * C.C_STABLE * b.w;
          else if (thB < lo) TB -= k * (thB - lo) + 0.3 * C.C_STABLE * b.w;
        }
        TA = clamp(TA, -capA, capA); TB = clamp(TB, -capB, capB);
        ps.err = eB;
      } else if (p.kind === 5) {
        // v0.6.0 Games: each knob plays the feel the screen's game asked for (see gameTorque)
        ps.g = null; ps.err = 0;
        TA = gameTorque(ps.gA, ps.gsA, thA, a.w, capA, a.st, t, live);
        TB = gameTorque(ps.gB, ps.gsB, thB, b.w, capB, b.st, t, live);
      } else if (p.kind === 4) {
        // Two-person safe: each knob is a 100-number dial with light clicks and a sharper tumbler tick on its own
        // number. A rests on its number, then B on its own while A stays put: OPEN. A moving off first: start again.
        // Geared together (harder): a slipping clutch drags each dial with the other, so A must hold firm while B
        // dials, and B must hold too, or the clutch pulls it back.
        const geared = p.geared && ps.sp !== 'open';
        if (!geared) { ps.g = null; ps.err = 0; }
        const sp = TAU / 100;
        const num = th => ((Math.round(th / sp) % 100) + 100) % 100;
        const nA = num(thA), nB = num(thB);
        if (live && ps.iA !== null && nA !== ps.iA && nA === p.nA) pulseFire(a.st, 90, Math.sign(a.w) || 1, capA);
        if (live && ps.iB !== null && nB !== ps.iB && nB === p.nB) pulseFire(b.st, 90, Math.sign(b.w) || 1, capB);
        ps.iA = nA; ps.iB = nB;
        const still = w => Math.abs(w) < d2r(10);
        const held = ok => { if (!ok) { ps.holdT = t; return false; } return t - ps.holdT >= SAFE2_HOLD_S; };
        if (!live) { ps.sp = 'A'; ps.holdT = t; }
        else if (ps.sp === 'A') {
          if (ps.rearm && nA !== p.nA) ps.rearm = false;           // after a re-lock: A must leave its number first
          if (held(!ps.rearm && nA === p.nA && still(a.w))) { ps.sp = 'B'; ps.holdT = t; pulseFire(a.st, 100, 1, capA); }
        } else if (ps.sp === 'B') {
          if (nA !== p.nA) { ps.sp = 'A'; ps.holdT = t; ps.scrambles++; }
          else if (held(nB === p.nB && still(b.w))) { ps.sp = 'open'; ps.openT = t; ps.opens++; pulseFire(b.st, 100, 1, capB); }
        } else if (ps.sp === 'open' && t - ps.openT > SAFE2_OPEN_S) { ps.sp = 'A'; ps.holdT = t; ps.rearm = true; }
        if (ps.sp === 'open') {
          TA = -0.02 * capA * Math.tanh(a.w / 0.3); TB = -0.02 * capB * Math.tanh(b.w / 0.3);
        } else {
          const amp = cap => (p.click / 100) * Math.min(0.6 * cap, C.K_STABLE * sp / TAU);
          const AA = amp(capA), AB = amp(capB);
          TA = -AA * Math.sin(TAU * thA / sp) - C.settleDamp(AA * TAU / sp, a.w) * a.w;
          TB = -AB * Math.sin(TAU * thB / sp) - C.settleDamp(AB * TAU / sp, b.w) * b.w;
          // 5 Dec (psionic001: "the numbers should have a soft click"): the detent above is under the shaft's own friction
          // at 3.6 deg a number, so each number also gets a soft 6 ms click pulse (Click strength). Never on top of
          // a pulse still running (the harder tick on your own number).
          if (live) for (const [s, th, cap] of [[a.st, thA, capA], [b.st, thB, capB]]) {
            if (s.pulseLeft > 0) continue;
            const i0 = s.clickIdx;
            detentClick(s, SAFE2_CLICK_SHARP, th / sp, cap);
            if (i0 !== null && s.clickIdx !== i0) s.pulseA *= (p.click / 100) * SAFE2_CLICK_A;
          }
        }
        if (geared) {
          const [gA, gB] = this._link(thA, thB, 1, SAFE2_GEAR_SLIP, SAFE2_GEAR_STIFF, live, capA, capB);
          TA = clamp(TA + gA, -capA, capA); TB = clamp(TB + gB, -capB, capB);
        }
        TA += pulseTorque(a.st); TB += pulseTorque(b.st);
      } else {
        ps.g = null; ps.err = 0;
        const K0 = d2r(p.key);
        const inNow = x => x >= KEY_IN * K0, outNow = x => x < KEY_OUT * K0;
        if (!live) { ps.phase = 'reset'; ps.inA = ps.inB = false; }
        else {
          if (ps.phase === 'reset' && thA < KEY_RESET * K0 && thB < KEY_RESET * K0) ps.phase = 'ready';
          if (ps.phase === 'ready') {
            if (!ps.inA && inNow(thA)) { ps.inA = true; ps.tA = t; pulseFire(a.st, 70, 1, capA); }
            if (!ps.inB && inNow(thB)) { ps.inB = true; ps.tB = t; pulseFire(b.st, 70, 1, capB); }
            if (ps.inA && outNow(thA)) ps.inA = false;
            if (ps.inB && outNow(thB)) ps.inB = false;
            if (ps.inA && ps.inB) {
              ps.dt = Math.abs(ps.tA - ps.tB);
              if (ps.dt <= p.window + 1e-9) { ps.phase = 'launch'; ps.launchT = t; ps.launches++; }
              else { ps.phase = 'fail'; ps.failT = t; ps.fails++; }
            } else if ((ps.inA && t - ps.tA > p.window) || (ps.inB && t - ps.tB > p.window)) {
              ps.dt = -1; ps.phase = 'fail'; ps.failT = t; ps.fails++;
            }
          } else if (ps.phase === 'launch') {
            if (outNow(thA) || outNow(thB)) { ps.phase = 'reset'; ps.inA = ps.inB = false; }
          } else if (ps.phase === 'fail') {
            ps.inA = ps.inB = false;
            if (t - ps.failT > FAIL_S) ps.phase = 'reset';
          }
        }
        const failed = ps.phase === 'fail' || ps.phase === 'reset';
        const heldA = ps.inA || ps.phase === 'launch', heldB = ps.inB || ps.phase === 'launch';
        TA = keyTorque(thA, a.w, p, capA, heldA, failed);
        TB = keyTorque(thB, b.w, p, capB, heldB, failed);
        const buzz = ps.phase === 'fail' ? 0.15 * Math.sin(TAU * FAIL_HZ * (t - ps.failT)) : 0;
        TA += buzz * capA + pulseTorque(a.st); TB += buzz * capB + pulseTorque(b.st);
      }
      a.st.pairT = TA; b.st.pairT = TB;
      const uA = a.tick(countsA), uB = b.tick(countsB);
      // Arm both on a touch of either; cut both if either is cut.
      if (a.state === 'active' && b.state === 'waiting') this._couple(a, b);
      else if (b.state === 'active' && a.state === 'waiting') this._couple(b, a);
      this._sync();
      return [uA, uB];
    }
    _couple(on, off) {
      if (off.time < off.armBlockUntil || off.spinBlock || off.st.crash) {
        // the waiting knob was just cut (oscillation) or is blocked: cut the other one too
        on.state = 'waiting'; on.ramp = 0; on.armBlockUntil = on.time + 0.6;
        on.notice = off.notice || 'The other knob stopped: torque cut. Turn a knob to resume.';
        on.noticeUntil = on.time + 6;
      } else {
        off.state = 'active'; off.ramp = 0; off.touchRef = off.theta;
      }
    }
  }

  // ---------------------------------------------------------------------------
  class Controller {
    constructor() {
      this.mode = 'free';
      this.params = Object.fromEntries(MODES.map(m => [m.id, defaults(m.params)]));
      this.sing = Object.assign({ on: false }, defaults(SING_PARAMS));
      this.capPct = 5; this.capUnlocked = false;
      this.tripRpm = 400;
      this.selfRpm = 120;             // motor-driven speed limit
      this.governed = false;
      this.time = 0; this.lastSign = 0; this.reversals = []; this.oscTime = 0;
      this.armBlockUntil = 0; this.spinBlock = false; this.notice = ''; this.noticeUntil = 0;
      this.autoOk = false;            // 5 Dec: an AUTO_START mode may start without a touch (set by enable / setMode)
      this.state = 'disabled';        // disabled | waiting | active | stopped
      this.stopReason = '';
      this.zero = 0;
      this.theta = 0; this.prevTheta = null;
      this.w = 0; this.wSlow = 0; this.prevWSlow = 0; this.acc = 0;
      this.ramp = 0; this.touchRef = 0;
      this.st = { integ: 0, wv: 0, wvAngle: null, fh: 0, nx: 0, pid: { p: 0, i: 0, d: 0 }, anchor: null, nut: 0, tooth: 0,
                  clickIdx: null, clickT: null, clickDir: 0, pulseQuiet: 0, pulseLeft: 0, pulseN: 0, pulseDir: 0, pulseA: 0,
                  e: 0, eB: 0, gc: 0, hq: null, pE: 0, pS: 0, ga: null, db: null, dw: 0, du: 0, di: 0, crash: false, wob: 0, wsg: 0, wlast: 0, wprev: 0, wE: 0, menuIdx: 0, station: 0,
                  safeU: null, safeStage: 0, safeBack: 0, safeOpen: false, safeExt: 0, safeDir: 0, safeRun: 0, safeNum: 0, safeVis: 0, safeVisU: null,
                  now: 0, ftgt: 0, flim: 0, clkN: null, beatN: null, fx: null, fcatch: false, fwalk: false, flipU: null, flipS: 0, latch: null, lArm: true, lT: 0 };
      this.singPhase = 0; this.singHz = 0; this.singAmp = 0;
      this.out = 0; this.outUnits = 0; this.effT = 0;
      this.spd = null; this.csv = false; this.vt = 0; this.spdD = 0;   // v0.2.15 speed mode
      this.limited = false; this.atCap = false; this.capUse = 0;
      this.copperW = 0;
      this.clockOff = 0;              // v0.5.0 Clock / Metronome: wall-clock seconds minus this.time (setClock)
    }
    // v0.5.0: line the Clock up with real time (seconds past the minute, or any seconds count)
    setClock(sec) { this.clockOff = sec - this.time; }

    // 3 Dec (psionic001: "Full power unlock should be universal"): every mode, the user accepts the warning first
    capLimit() { return this.capUnlocked ? C.FULL_CAP_PCT : C.HARD_CAP_PCT; }
    capEff() { return clamp(this.capPct, 0, this.capLimit()); }      // the cap actually in use in this mode
    capNm() { return this.capEff() / 100 * C.RATED_NM; }
    capUnits() { return Math.round(this.capEff() * 10); }   // 60E0h/60E1h value

    setCap(pct) { this.capPct = clamp(Math.round(pct), 0, this.capUnlocked ? C.FULL_CAP_PCT : C.HARD_CAP_PCT); }
    setCapUnlock(on) { this.capUnlocked = !!on; if (!on) this.capPct = Math.min(this.capPct, C.HARD_CAP_PCT); }

    enable() {
      if (this.state === 'active' || this.state === 'waiting') return;
      this.state = 'waiting'; this.stopReason = '';
      this.autoOk = true;
      this._rearm();
      // 3 Dec (psionic001: "If I wind up spring before enable, then click enable it unwinds violently"): ENABLE
      // lands on the mode the same way a mode change does
      this._land();
    }
    // Drop whole turns and, for a mode with a rest zone, take the knob there gently (see setMode)
    _land() {
      this.st.homeSlow = false;
      if (this.mode !== 'pair' && this.mode !== 'safe' && typeof this.theta === 'number' && typeof this.zero === 'number') {
        const r = this.theta - this.zero, band = homeBand(this.mode, this.params[this.mode]);
        let k = Math.round(r / TAU);
        if (band) {
          let bd = null, bx = 0, bj = k;
          for (let j = k - 8; j <= k + 8; j++) {
            const x = r - TAU * j, d = x < band[0] ? band[0] - x : x > band[1] ? x - band[1] : 0;
            if (bd === null || d < bd - 1e-9 || (Math.abs(d - bd) <= 1e-9 && Math.abs(x) < Math.abs(bx))) {
              bd = d; bx = x; bj = j;
            }
          }
          k = bj;
          this.st.homeLo = band[0]; this.st.homeHi = band[1]; this.st.homeSlow = true;
        }
        this.zero = this.theta - (r - TAU * k);
      }
    }
    stop(reason) {
      this.state = reason ? 'stopped' : 'disabled';
      this.stopReason = reason || '';
      this.out = 0; this.outUnits = 0; this.ramp = 0;
    }
    setMode(id) {
      if (!MODE_BY_ID[id]) return;
      this.mode = id;
      this.st.nut = 0;
      this.autoOk = true;
      if (this.state === 'active') this.state = 'waiting';
      // v0.3.1 (psionic001, 19 Nov: Flywheel spinning, click Menu -> Menu spun and clicked out of control): a new
      // mode never takes over a spinning knob. Torque stays off until it has stopped.
      if (Math.abs(toRpm(this.w)) > C.SWITCH_RPM) {
        this.spinBlock = true;
        this.notice = 'Mode changed while the knob was spinning: torque stays off until it stops.';
        this.noticeUntil = this.time + 6;
      }
      this._rearm();
      // (3 Dec, psionic001: Flywheel -> Menu List / Bungee, Non-Newtonian -> Spring "rewinds"; "landing on every
      // menu item, it always just finds the reset point and doesn't do multiple wind return to zero"). Landing on
      // ANY mode drops whole turns (same dial position): zero is the nearest one, or for a mode with a rest zone
      // (Spring/PID: zero; End Stops/Bungee: between the ends/slack; Menu List: the list, which can be several
      // turns long) the turn that puts the knob in it or nearest it. If the knob is still outside that zone, the
      // first return is a gentle drive at HOME_RPM (st.homeSlow), never a multi-turn unwind.
      this._land();
      if (id === 'safe') this.lockSafe();             // v0.3.5: a fresh, locked dial under one turn
    }
    setSpeedLoop(Kv, Ti) { this.spd = Kv ? { Kv, Ti: Ti || C.SPEED_TI } : null; }
    setZero() { this.zero = this.theta; this.st.integ = 0; this.st.homeSlow = false; }
    resetI() { this.st.integ = 0; this.st.di = 0; }
    newNut() { this.st.nut = 0; this.st.anchor = null; }
    lockSafe() {
      this.st.safeOpen = false; this.st.safeStage = 0; this.st.safeBack = 0; this.st.safeU = null; this.st.safeVis = 0;
      this.st.safeVisU = null;
      // v0.3.5 (psionic001: after the Flywheel had turned it 7000 deg the lock didn't work): drop whole turns, so the
      // dial starts under one rotation (the number shown stays the same)
      if (typeof this.theta === 'number' && typeof this.zero === 'number') {
        const r = this.theta - this.zero; this.zero = this.theta - (((r % TAU) + TAU) % TAU);
      }
    }
    _rearm() {
      this.touchRef = this.theta; this.ramp = 0;
      this.st.integ = 0; this.st.wv = this.w; this.st.wvAngle = null; this.st.fh = 0; this.st.nx = 0; this.singPhase = 0; this.st.anchor = null;
      this.st.clickIdx = null; this.st.clickT = null; this.st.clickDir = 0; this.st.pulseQuiet = 0; this.st.pulseLeft = 0;
      this.st.e = 0; this.st.eB = 0; this.st.gc = 0; this.st.hq = null; this.st.pE = 0; this.st.pS = 0; this.st.ga = null; this.st.db = null; this.st.dw = 0; this.st.du = 0; this.st.di = 0;
      this.st.crash = false; this.st.safeU = null; this.st.wob = 0; this.st.wsg = 0; this.st.wlast = 0; this.st.wprev = 0; this.st.wE = 0;
      this.st.clkN = null; this.st.beatN = null; this.st.fx = null; this.st.fwalk = false; this.st.flipU = null; this.st.flipS = 0; this.st.latch = null; this.st.lArm = true; this.st.lT = 0;
    }

    /** One 1 kHz cycle. counts = actual position (6064h). Returns the 6071h value. */
    tick(counts) {
      const th = counts * TAU / C.COUNTS_PER_REV;
      if (this.prevTheta === null) { this.prevTheta = th; this.theta = th; this.zero = th; this.touchRef = th; }
      const wRaw = (th - this.prevTheta) / C.DT;
      this.prevTheta = th; this.theta = th;
      this.w += lpA(300, C.DT) * (wRaw - this.w);
      this.wSlow += lpA(25, C.DT) * (wRaw - this.wSlow);
      const accRaw = (this.wSlow - this.prevWSlow) / C.DT; this.prevWSlow = this.wSlow;
      this.acc += lpA(15, C.DT) * (accRaw - this.acc);

      const enabled = this.state === 'waiting' || this.state === 'active';
      if (enabled && Math.abs(toRpm(this.w)) > this.tripRpm) this.stop('Overspeed trip at ' + Math.round(Math.abs(toRpm(this.w))) + ' rpm');

      // SAFETY: sustained-oscillation cut. Ringing that dies away is allowed (that is what a
      // low D looks like). Fast reversals (>= 12 per second at > 15 rpm) that keep going for
      // 1.5 s cut the torque and re-arm: turn the knob by hand to resume. No re-enable needed.
      const big = Math.abs(toRpm(this.w)) > 15;
      const sgn = big ? Math.sign(this.w) : 0;
      // 5 Dec: not the reversals a click pulse just caused (see detentClick)
      const quiet = this.st.pulseQuiet > 0;
      if (quiet) this.st.pulseQuiet--;
      if (sgn && this.lastSign && sgn !== this.lastSign && !quiet) this.reversals.push(this.time);
      if (sgn) this.lastSign = sgn;
      while (this.reversals.length && this.reversals[0] < this.time - 0.25) this.reversals.shift();
      if (this.reversals.length >= 3) this.oscTime += C.DT;
      else this.oscTime = Math.max(0, this.oscTime - 2 * C.DT);
      if (this.state === 'active' && this.oscTime > 1.5) {
        this.oscTime = 0; this.reversals.length = 0;
        this.state = 'waiting'; this.ramp = 0; this.st.integ = 0;
        this.armBlockUntil = this.time + 0.6;     // let the shaft settle before a touch can re-arm
        this.autoOk = false;                      // ... and only a touch, never AUTO_START
        this.notice = 'Sustained oscillation: torque cut. Turn the knob to resume.';
        this.noticeUntil = this.time + 6;
      }
      if (this.state === 'waiting' && this.time < this.armBlockUntil) this.touchRef = th;
      if (this.spinBlock) { this.touchRef = th; if (Math.abs(toRpm(this.w)) < 5) this.spinBlock = false; }
      this.time += C.DT;
      this.governed = false;

      if (this.state === 'waiting' && (Math.abs(th - this.touchRef) > d2r(C.TOUCH_DEG) ||
          (this.autoOk && C.AUTO_START.includes(this.mode) && this.time >= this.armBlockUntil && !this.spinBlock))) {
        this.state = 'active'; this.ramp = 0; this.st.wv = this.w; this.st.wvAngle = null; this.st.fh = 0;
      }

      const cap = this.capNm();
      let T = 0, limited = false, singAmp = 0, singHz = 0;
      const speed = this.spd !== null && C.SPEED_MODES.includes(this.mode);
      this.csv = false; this.vt = 0;
      if (this.state === 'active' && speed) {
        // v0.2.15: the drive's speed loop does the damping (no Sing: no torque to add it to)
        this.ramp = C.NO_RAMP.includes(this.mode) ? 1 : Math.min(1, this.ramp + C.DT / C.RAMP_S);
        const { Kv, Ti } = this.spd;
        const lim = Math.min(this.selfRpm, 0.8 * this.tripRpm);
        let [vt, D] = speedCommand(this.mode, this.params[this.mode], th - this.zero, this.w, cap,
                                   this.st, Kv, this.ramp, lim);
        // No integral to cancel: C01.02 is written at 512.00 ms, which the A6 manual says turns the
        // speed loop's integral action off, so the drive's loop is proportional only.
        const vmax = fromRpm(0.8 * this.tripRpm);
        vt = clamp(vt, -vmax, vmax);
        this.csv = true; this.vt = vt; this.spdD = D;
        this.effT = clamp(Kv * (vt - this.w), -cap, cap);
      } else if (this.state === 'active') {
        this.ramp = C.NO_RAMP.includes(this.mode) ? 1
          : Math.min(1, this.ramp + C.DT / (C.FAST_RAMP.includes(this.mode) ? C.FAST_RAMP_S
                                            : C.AUTO_START.includes(this.mode) ? C.AUTO_RAMP_S : C.RAMP_S));
        this.st.now = this.time + this.clockOff;
        const r = modeTorque(this.mode, this.params[this.mode], th - this.zero, this.w, this.acc, cap, this.st);
        limited = r.limited;
        let eff = r.T;
        if (this.st.homeSlow) {
          // 3 Dec: the first return to zero after a mode change is a gentle drive at HOME_RPM (not the full
          // spring, which overshot the speed limit to 50-70 rpm through the 4 ms delay); the spring takes over
          // within HOME_HANDOFF_DEG. A hand can hold or turn it as usual (at most 30 % of the cap).
          const x = th - this.zero, e = x < this.st.homeLo ? x - this.st.homeLo : x > this.st.homeHi ? x - this.st.homeHi : 0;
          // a zone with ends (End Stops, Bungee, Menu List): hand over once inside it, never at the wall
          if (this.st.homeHi > this.st.homeLo ? e === 0 : Math.abs(e) < d2r(C.HOME_HANDOFF_DEG)) this.st.homeSlow = false;
          else eff = clamp(C.C_STABLE * (-Math.sign(e) * C.HOME_RPM * TAU / 60 - this.w), -0.3 * cap, 0.3 * cap);
        }
        if (this.st.crash) {                         // Drone Arm: tipped past 100 degrees
          const why = this.st.crash;
          this.st.crash = false; this.st.db = null; this.st.wob = 0;
          this.state = 'waiting'; this.ramp = 0; eff = 0;
          this.armBlockUntil = this.time + 0.6; this.autoOk = false;
          this.notice = 'Crashed: the drone ' + why + '. Torque off. Turn the knob to fly again.';
          this.noticeUntil = this.time + 6;
        }

        // Sing overlay
        const s = this.sing;
        if (s.on && SING_MODES.has(this.mode) && cap > 0) {
          const level = this.mode === 'flywheel'
            ? Math.abs(this.st.wv) / fromRpm(this.tripRpm)
            : Math.abs(clamp(eff, -cap, cap)) / cap;
          const st0 = s.start / 100;
          const x = clamp((level - st0) / Math.max(1 - st0, 1e-3), 0, 1);
          if (x > 0) {
            singHz = lerp(s.lo, Math.max(s.lo, s.hi), x);
            singAmp = (s.vol / 100) * C.SING_MAX_FRACTION * cap * x;
          }
        }
        eff = clamp(eff, -(cap - singAmp), cap - singAmp);
        this.effT = eff;
        let tone = 0;
        if (singAmp > 0) {
          this.singPhase = (this.singPhase + TAU * singHz * C.DT) % TAU;
          const sn = Math.sin(this.singPhase);
          tone = singAmp * (this.sing.wave === 1 ? Math.tanh(4 * sn) / Math.tanh(4) : sn);
        }
        T = (eff + tone) * this.ramp;

        // SAFETY: motor-driven speed limit. The motor may resist at any speed, but it may only
        // push the shaft along (T and w the same sign) below selfRpm. Stops a released spring or
        // wall from flinging the knob. Flywheel may drive up to the virtual wheel's speed,
        // which only your own spin can raise.
        const rpmNow = Math.abs(toRpm(this.w));
        let lim = Math.min(this.selfRpm, 0.8 * this.tripRpm);
        if (this.mode === 'flywheel' || this.mode === 'choc' || this.mode === 'drawer') lim = Math.max(lim, Math.abs(toRpm(this.st.wv)) * 1.05);
        // v0.4.0 gearbox: knob A may be driven as fast as a hand on knob B makes it go (x ratio), never past
        // 80 % of the overspeed trip (psionic001, 2 Dec: "8:1 ... too hard to turn the gear (B)")
        if (this.mode === 'pair' && this.st.pairLim > lim) lim = Math.min(this.st.pairLim, 0.8 * this.tripRpm);
        if (this.mode === 'magnet' || this.mode === 'switch') lim = Math.min(lim, C.MAGNET_SNAP_RPM);
        // (5 Dec: not the Clock any more; its strong hold against a hand chattered on a 30 rpm limit, so it uses
        // the normal motor-driven speed limit, like Spring)
        if (this.mode === 'metro') lim = Math.min(lim, this.st.flim || C.FOLLOW_RPM);
        if (T * this.w > 0 && rpmNow > lim * 0.8) {
          const k = clamp((lim - rpmNow) / (lim * 0.2), 0, 1);
          if (k < 1) this.governed = true;
          T *= k;
        }
      } else {
        this.effT = 0;
        this.st.wv = this.w; this.st.wvAngle = null; this.st.fh = 0;
      }

      // Second barrier: the same cap the drive enforces through 6072h.
      T = clamp(T, -cap, cap);
      const units = clamp(Math.round(T / C.RATED_NM * 1000), -this.capUnits(), this.capUnits());

      this.out = units / 1000 * C.RATED_NM;
      this.outUnits = units;
      this.limited = limited;
      this.singAmp = singAmp; this.singHz = singHz;
      this.atCap = cap > 0 && Math.abs(this.effT) >= 0.97 * cap;
      this.capUse += (C.DT / 2) * ((this.atCap ? 1 : 0) - this.capUse);
      const I = Math.abs(this.out) / C.KT;
      this.copperW += (C.DT / 0.5) * (1.5 * I * I * C.R_PHASE - this.copperW);
      return units;
    }
  }

  // ---------------------------------------------------------------------------
  class SimMotor {
    constructor() {
      this.theta = 0; this.w = 0; this.tauAct = 0;
      this.hand = { held: false, target: 0, targetW: 0, torque: 0 };
      this.vInt = 0; this.wMeas = 0;
      this.MAX_HAND = 2.5;
      this.setGrip(2);
      this.q = [];
    }
    /** Call once per control cycle: the torque the drive applies now (measured 18 Nov: ~4 ms late). */
    delay(tau) { this.q.push(tau); return this.q.length > C.SIM_DELAY_TICKS ? this.q.shift() : 0; }
    /** Simulated finger grip stiffness, N·m/rad. A light pinch on a Ø60 knob is roughly 0.3-1,
        a firm grip several. Softer grips let notches and walls show as stick-and-jump. */
    setGrip(k) {
      this.K_HAND = k;
      this.C_HAND = 2 * 0.3 * Math.sqrt(k * C.J);
    }
    step(dt, tauCmd) {
      this.tauAct += lpA(C.TORQUE_FILTER_HZ, dt) * (tauCmd - this.tauAct);
      let Th = 0;
      if (this.hand.held) {
        Th = clamp(this.K_HAND * (this.hand.target - this.theta) + this.C_HAND * (this.hand.targetW - this.w),
                   -this.MAX_HAND, this.MAX_HAND);
      }
      this.hand.torque = Th;
      // Stick-slip friction (v0.2.14): the bench knob comes to rest 2.8° short of zero with
      // 0.04 N·m still commanded (psionic001's PID recordings, 18 Nov), so it sticks below ~0.045 N·m.
      const Tn = this.tauAct + Th;
      if (this.w === 0) {
        if (Math.abs(Tn) <= SimMotor.F_STATIC) return;
        this.w = dt * (Tn - SimMotor.F_KINETIC * Math.sign(Tn)) / C.J;
      } else {
        const w0 = this.w;
        this.w += dt * (Tn - SimMotor.F_KINETIC * Math.sign(w0) - 1e-4 * w0) / C.J;
        if (Math.sign(this.w) !== Math.sign(w0) && Math.abs(Tn) <= SimMotor.F_STATIC) this.w = 0;
      }
      this.theta += this.w * dt;
    }
    // The drive's own speed loop (v0.2.15): PI on speed inside the drive, then filter and limit.
    // Ti at 0.512 s (512.00 ms) means no integral action (A6 manual, C01.02).
    stepCsv(dt, vt, Kv, Ti, cap) {
      this.wMeas += lpA(2000, dt) * (this.w - this.wMeas);
      const e = vt - this.wMeas;
      this.vInt = Ti >= C.SPEED_TI - 1e-9 ? 0 : clamp(this.vInt + e * dt, -cap * Ti / Kv, cap * Ti / Kv);
      this.step(dt, clamp(Kv * (e + this.vInt / Ti), -cap, cap));
    }
    csvReset() { this.vInt = 0; this.wMeas = this.w; }
    counts() { return Math.round(this.theta / TAU * C.COUNTS_PER_REV); }
  }
  SimMotor.F_STATIC = 0.045;   // N·m, measured 18 Nov (see step)
  SimMotor.F_KINETIC = 0.03;


  return { GAME_NAMES, gameSanitize, springFullDeg, C, MODES, MODE_BY_ID, SING_PARAMS, SING_MODES, Controller, SimMotor, Pair, modeTorque,
           clamp, lerp, d2r, r2d, toRpm, fromRpm, TAU, hash, droneBody };
})();
