# Changelog

All dates 2026. "Bench" means tested on the real servo; "simulator" means the simulator, mock and fake drive only.
[DEVELOPMENT.md](DEVELOPMENT.md) explains how each fix was found and checked.

## v0.6.3 (6 Dec; simulator only, psionic001's batch 4 plus a Moon Lander fix)
- **Moon Lander: the landing pad is easy to see.** The pad is a bright deck on the crater floor, with green edge
  lights that blink. A bobbing PAD marker above it stays readable at any zoom, and when the pad is out of view an
  arrow at the screen edge shows its direction and distance.
- **Moon Lander: the camera always shows the lander AND the whole pad**, from the wide shot at the start down to
  full zoom at touchdown (it frames a box holding both). When the lander is small on screen, pale blue corner
  brackets mark it.
- **New landscape / New wire shape / New road / New canyon fixed.** The restart flag was never cleared, so the game
  rebuilt itself every frame until New game was pressed. Now one press starts one clean game, and the number
  slider shows the new value.
- **Road Steer: the pedal knob tells you where centre is.** A lighter centring spring ("Pedal spring", default
  45 %, at most the old strength), a soft notch at centre, and a click each time it crosses centre ("Pedal centre
  click"; it must go 3 deg past centre to click again). Anticlockwise = brake, clockwise = accelerate.
  games_study also runs the pedal at its extremes: ALL PASS, fastest 357 rpm (a released pedal at full spring).
- **Handheld LCD games (new).** Three original two-button games in a pale LCD look, with dark segment sprites, faint
  ghost segments, a 7-segment score, three-strike misses, beeps (Beeps: On/Off), and steps that speed up as you
  score. **The knobs are buttons:** each knob sits on a light spring. A short twist either way past 12° is one press,
  and you feel a click. The knob springs back and must return within 5° before it presses again. Knob A is LEFT,
  knob B is RIGHT, and Knob roles / direction work as in every game. The shared code is in games/_lcd.js.
  - **Sky Drop Rescue (game 15):** row the rescue boat between three spots to catch parachutists drifting down three
    lanes of different lengths.
  - **Plank Walk (game 16):** slide your plank under walkers as they step over four gaps in a footpath.
  - **Ball Basket (game 17):** catch balls from four chutes. The basket holds five, and the points only count when you
    empty it into a bin at either edge. A ball landing in a full basket overflows.
- games_study now loads helper files (names starting with _) first. All three games are in its ranges.
- **Checks:** games_study ALL PASS, JS/Python parity 54/54 (only the game name list in engine.js changed), pair parity
  ALL MATCH. A headless autopilot plays each new game for 5 minutes, which shows they are winnable. Each game was
  opened in the preview with no console errors. Not tried on the knobs.

## v0.6.2 (6 Dec; simulator only, psionic001's batch 3 game requests)
- **Moon Lander:** smooth, realistic lunar ground in place of the straight-line polygon. It is built from gentle
  rolling regolith at four scales, small craters with bowl floors and raised rims, scattered rocks, soft crater
  shadows, horizon hills and the Earth. The landing pad sits on the flat floor of a small shallow crater, with a rim
  on each side. Ground contact now uses the three footpads (tilt included), not the body centre.
- **Moon Lander: the throttle always starts at 0 %.** It is measured from where knob A sits when each game starts
  (new game, new landscape, swap or reverse). The idle and full stops move with it, so the engine is off until you
  turn it up.
- **Bow and Arrow, in 3-D.** A perspective archery range seen from over the archer's shoulder. Knob A (left) raises
  and lowers the bow, so the arrow flies a real arc. Knob B (right) draws. The string is straight at rest, the limbs
  bend as you draw, and the sight shows where the arrow points. The target sits higher on the screen, in front of a
  grassy mound. Its distance changes with every arrow (15-35 m, or fixed at 25 m), and stuck arrows stay in it.
- **Road Steer: a 3-D driver's view.** The road ahead is drawn in perspective, with kerbs, streaming grass, horizon
  hills that swing round as you turn, the bonnet, and a steering wheel that turns with knob A.
- **Camera Wheels: Target option.** Choose a 3-D aircraft, a 3-D UFO (chasing rim lights) or a flapping bird. Each
  is a small shaded 3-D model that banks, pitches and turns towards or away from the camera as it flies.
- **Fishing Reel: the fish is now an animated marlin.** It has a swimming wave, bill, sail, sickle tail and pale
  bars. It faces the way it is going, and it sometimes leaps clear of the water, with splashes, at the end of a big
  run.
- **Crane Drop: Machine option, Delivery drone.** The drone follows knob A with a little lag and tilts into the move,
  with spinning props and a parcel on a winch tether. The knob labels change to match (games can now name their
  knobs from their settings: `knobsFor` in games/core.js).
- **New game: Canyon Jump (game 14).** A side view. Knob A is the accelerator and knob B the brake, both springing
  back like pedals. Drive off the kicker ramp, fly the canyon, land on the far ramp and stop in the green box. The car
  squats nose-up under power and dives nose-down under braking, with brake lights. A random head- or tailwind is
  shown in km/h with an arrow. You feel engine rumble, a tap at the lip, a thump on landing, and ABS pulses when you
  stamp on the brake.
- **Lock Pick:** no "binding scratch" at the pick's bottom stop. Detents plus friction against the wall gave an
  intermittent oscillation cut-out (100 % cap, light grip, about 1 run in 6 in the games study).
- **Checks:** games_study ALL PASS, with Canyon Jump and the drone added. JS/Python parity 54/54, pair parity all
  match. Every game was opened in the preview with no console errors. Not tried on the knobs.

## v0.6.1 (in progress, 6 Dec; simulator only, after psionic001's first look at the games)
- **Every game: Knob roles (As shown / Swapped) and Knob A / Knob B direction (Normal / Reversed)**, for left- and
  right-handed players. Done once in games/core.js: a game only sees its own knob A and B, and its feel (walls,
  springs, push, taps) is turned round to match the physical knobs before it is sent.
- **Sketch Pad:** a knob turned on past the frame now slips like a clutch 8° into the wall, so turning back moves
  the stylus straight away (before, you had to un-turn every extra turn). Frame wall softened to 0.5 (0.8 rang with
  the slip at 50-100 % cap in the games study).
- **Buzz Wire:** turning knob B clockwise now turns the loop clockwise; the handle drawing is removed.
- **Moon Lander:** new Engine power slider, 50-100 % (50 % = the old engine, 100 % = twice the thrust).
- **Balance Pole:** new Weight on top of the pole slider (0-5 kg on a 1 kg pole), with the real physics.
- **Beat Keeper removed** (moved to attic/).
- **New single-knob modes** (psionic001's ideas, 6 Dec), both engines, parity-checked:
  - **Push Latch**: a push-to-open cupboard catch. Clockwise pushes the door in; bottom it out and let go: closed
    pops open, open springs back a little and latches. Gentle ejector spring (fades with outward speed, at least
    ~0.06 N.m so a 5 % cap still pops it), a catch click, re-arms only once the door has settled 0.12 s.
  - **Soft-Close Drawer**: the Flywheel's virtual body as a drawer on runners. Shove it shut and it rolls; in the
    soft-close zone a one-way damper (on the drawer and on the knob) catches it and a light spring draws it shut at
    ~10 rpm; clunk on the fully-open stop. A shoved drawer keeps rolling (the Chocolate Wheel's hand rule).
- **Lock Pick rebuilt**: key pin + driver pin per chamber, random lengths, plain and spool drivers (false set, then
  counter-rotation: ease the tension to set it), a shear line, 3-7 chambers, View: Show pins / Lock only / Eyes closed.
- **Moon Lander**: drawn as the Apollo Lunar Module to scale, zooms in to ~28 m near the ground, and the exhaust
  blows lunar dust out sideways below ~25 m.
- New study `live/tools/latch_drawer_study.cjs` (ALL PASS). Known, as End Stops: a drawer let go 70° past its open
  stop springs back at up to ~350 rpm (under the 400 rpm trip).
- games_study: loads only `*.js` game files (it was also loading `.bak` backups over the real games), and runs the
  new settings at their extremes plus a Sketch knob wound past the frame. ALL PASS at 15/50/100 % cap.

## v0.6.0 (in progress, 5 Dec overnight; simulator and fake drives only, nothing felt on the bench yet)
- **New menu group: Games** (psionic001, 5 Dec), 14 two-knob games. Each game runs on the screen and tells the
  1 kHz loop what each knob should feel (springs, walls, drag, clicks, taps, buzz, rumble); every safety rule of the
  Two knob demo still applies. Sketch Pad, Buzz Wire (Auto and Drive), Camera Wheels, Marble Maze (3-D, three.js),
  Bow and Arrow, Paddle Ball, Moon Lander, Lock Pick, Catapult, and five new ones: Balance Pole, Fishing Reel,
  Crane Drop, Road Steer, Beat Keeper. Each has its own sliders, New game, and a short how-to.
- **Menu groups fold on click**, also the group you are in.
- **Chocolate Wheel flap** is a one-sided rubber blade: it only pushes back, never pulls the pins in, never
  stretches, and flips the right way when a pin bounces back against it.
- **Notches click sharply again**: a click's own kick no longer counts towards the oscillation cut when the knob
  keeps turning the same way.
- Game feel limits found by the new closed-loop study: game drag is never steeper than the loop can damp, detents
  never make a spring stiffer than K_STABLE, and rumble never shakes a free knob past ~10 rpm.
- New checks: `live/tools/games_study.cjs` (every game, closed loop, 15/50/100 % cap, three grips),
  `live/tools/fake_games_e2e.py` (games through the real worker and two fake drives); pair parity covers games.
- The live server says .js files are JavaScript (some Windows PCs get that wrong, and the 3-D maze needs it).

## v0.5.0 (in progress, 5 Dec; simulator and fake drive only)
- **New menu group: Responsive.** Modes that move the knob by themselves, to time or outside data
  (psionic001, 5 Dec). Like every mode they start only after your first touch, and a hand can always hold them.
- **Clock**: the knob is a second hand on the PC's time, one turn a minute. Ticking (6 degrees a second with a tick
  you feel, like a quartz clock) or Smooth sweep. Hold it and you feel it push; let go and it catches up the short
  way at no more than 30 rpm. Simulator: keeps time to within 1 degree from 5 % to 50 % cap.
- **Metronome**: the knob swings side to side in time (30 to 200 bpm) and ticks at the end of each swing, harder on
  the first beat of the bar. The arm never swings faster than 60 rpm, so at fast tempos the swing gets smaller.
- New check: `live/tools/responsive_study.cjs`; parity scenarios cover both modes.

## v0.4.0 (2 Dec; simulator and fake drives)
- **ENABLE no longer unwinds a knob wound while switched off** (3 Dec, bench: Spring wound before ENABLE "unwinds
  violently"). ENABLE now lands on the mode exactly like a mode change: whole turns dropped, then a 30 rpm return
  into the mode's rest zone. Simulator: Spring wound 3.4 turns turns back 164 degrees at most 25 rpm (was 1243).
- **ENABLE shows it coming online** (3 Dec): while it connects and checks, the button turns dark blue and a bright
  blue fill wipes left to right (connect, direction check, link check, switch on), then it goes back to normal.
  A second press while it is starting does nothing.
- **Full-power unlock works in every mode** (3 Dec: "Full power unlock should be universal"). Spring, Set
  Position, Drag, Non-Newtonian, Notches, Radio Tuner and Gear Backlash were held at 50 % because they buzzed above
  it in the simulator; they now go to 100 % too, and the warning says so.
- **Full-power warning is a box in the middle of the page**: tick "I understand the dangers", then Unlock (Cancel or
  Esc closes it). It replaces the browser's confirm box, which froze the page: the worker lost contact with the screen
  and switched the drives off (bench log 3 Dec 10:57:50), so ENABLE had to be pressed a second time.
- **Torque filter C01.03 choice is back** (leave as it is / 200 Hz / 400 Hz), under the adapter list before ENABLE.
  It was lost by mistake from the screen in the 2 Dec ENABLE/STOP panel. It now works in the Two knob demo too:
  recorded, set and put back on both drives. The Drive link panel shows the value in use.
- **No mode unwinds whole turns any more** (3 Dec, bench: Flywheel -> Menu List / Bungee, and Flywheel -> Gear
  Backlash -> Bungee "fully unwind"). Landing on any one-knob mode drops whole turns, same dial position. A mode
  with a rest zone (Spring and Learn PID: zero; End Stops: inside the cushion; Magnetic Ends: between the ends;
  Bungee: the slack; Menu List: the list, which can be several turns long) picks the turn that puts the knob in it
  or nearest it, and if the knob is still outside, takes it there at 30 rpm before the normal feel takes over.
  Simulator (`live/tools/landing_study.cjs`): Flywheel wound 5.4 turns and Non-Newtonian 4.3 turns, landing on every
  mode, plus four chains: never more than 152 degrees of travel, return at most 26 rpm (was up to 343 rpm).
- **Spring no longer rewinds whole turns** (3 Dec, bench: after Non-Newtonian, Spring "rewinds"). Switching to
  Spring or Learn PID now drops whole turns, so zero is at most half a turn away, by the shortest way, on the same
  dial position. The first return is a gentle drive at 30 rpm (simulator: 26 rpm, was up to 120) until 10 degrees
  from zero, then the normal spring finishes.
- **Left menu in two groups** (3 Dec): **One knob demo** and **Two knob demo**. Clicking one opens it and closes
  the other. The five two-knob demos (Linked shaft, Two-key launch, Tug of war, Remote surgery, Two-person safe) are
  menu items now, not tabs on the right panel. Menu items are 30 % lower so more fit; icons and text unchanged.
- **Two knob demo** (new menu item): two drives on one cable, two knobs on screen.
  - **Linked shaft:** turn either knob and the other follows; hold one and the other feels held. Ratio 1-8
    (a gearbox: one knob turns easily, the other pushes harder), a Reverse switch, stiffness and a slip clutch.
  - **Two-key launch:** each knob is a spring-loaded key with an end stop. Both keys must click in within a
    set time (0.5 s by default) to LAUNCH; otherwise it fails with a buzz and both keys spring back.
  - **Tug of war, Remote surgery (0-200 ms delay, wall or sponge), Two-person safe:** the other three demos.
  - **The rest of the original five ideas:** Tug of war gets a **Handshake** mode (no line, no score) and a
    **Handicap** slider (0-75 %, helps A or B: a lighter gear, passive like the gearbox; simulator: at 50 % the
    helped knob gets exactly half the pull). Remote surgery gets a **Notch** obstacle. Two-person safe gets
    **Geared together**: a 10-degree slipping clutch links the dials, so both must hold firm.
  - **Unlock / lock zero:** the first press takes all torque off both knobs so each can be turned to its start;
    the second press sets both zeros there and links them again (it used to zero them where they stood).
  - **Gearbox fix:** at 8:1, turning knob B by hand took 0.4-0.75 N.m (bench: "too hard"), because B feels
    knob A's friction and lag 8 times over and A was held to 120 rpm. Knob A now gets a little friction help
    and one-sided speed matching, and may spin as fast as your hand on B asks (never past 80 % of the overspeed
    trip). Simulator: 0.11-0.19 N.m at 8:1, and A still turns easily against a held B.
  - ENABLE, STOP, a fault, lost frames or an oscillation cut on either knob acts on both.
  - The app accepts exactly two EtherCAT devices only for this demo; normal sessions still need exactly one.
  - **One-knob modes with two drives connected** (3 Dec, bench: "single motor features are not working"): they
    used to be refused until you disconnected. Now they run on knob A, and knob B gets no torque.
    ENABLE now counts the drives on the cable itself (one = one knob, two = two knobs, more = refused), so it
    no longer matters which mode is on screen when you connect, and the screen no longer jumps back to the
    Two knob demo.
  - **ENABLE clears a drive fault left over from before** (3 Dec, bench: both drives showed fault 0x8700 after
    the app was closed while switched on, and ENABLE stopped at stage 1). It used to stop at stage 1, and stage 3
    refused a faulted drive, while a fault can only be reset in stage 3, so it could never clear. Now ENABLE
    carries on to stage 3 (power stage off) and resets the fault on either drive. Switching on is still refused
    while a fault remains.
    C06.20 is recorded and put back on both drives. Speed mode and the torque-filter test are off for two knobs.
  - Its own stage 3 checklist: round, smooth knobs on both shafts, and everyone can reach STOP.
- **Just ENABLE and STOP.** After the first-run set-up wizard, ENABLE connects, checks and switches on by
  itself; STOP switches off. The stage buttons, the Start button, Guided mode, the daily bench checklist and
  "Back to stage 2" are gone from the screen (the app still passes every stage and safety gate on its own).
  Kept: alerts, faults, the Safety panel (folded while connecting), a one-line bench reminder, "Put back drive
  settings", Disconnect.
- **Knob direction** (a banner at the top of the screen): "Turn knob A clockwise", then "Turn knob B clockwise"
  (one knob: "Turn the knob clockwise"). Whichever way each drive counted that turn sets it Normal or Reversed
  (factory setting = Normal). Turning the other knob by mistake is pointed out; Start again any time. Asked the
  first time and whenever the drives change (not daily). The Drive link panel shows the result with a **Check
  direction again** button (switches off, reconnects, asks again; power stays off). The manual Normal/Reversed
  buttons are gone.
- **No more one-turn check** (marking the knob and turning it exactly one turn). Counts per turn come from the
  drive: 131072 for the 17-bit encoder (A6-EC manual) scaled by the drive gear ratio 6091h (factory 1:1). If the
  ratio can't be read, or two drives differ, the app won't switch on.
- Fixed: "Put back drive settings" (and other hidden rows) showed even when there was nothing to put back. Found on the
  bench: a direction saved weeks earlier for another drive made two linked knobs turn against each other.
- Found in the browser check and fixed before release: changing the ratio or direction mid-session no longer
  makes knob B jump, and at the 5 % bring-up cap the keys now spring back (their spring was weaker than the
  motor's stiction).
- New tests: `pair_study.cjs`, `pair_parity.py`, `mock_pair_test.py`, `fake_pair_e2e.py`, `dircheck_test.py`.

## v0.3.8 (2 Dec): first public release
- Public README with the build story, safety rules and quick start; this changelog; the development process.
- Print settings in [HARDWARE.md](HARDWARE.md).

## v0.3.7 (2 Dec; simulator)
- STEPPERONLINE motor badge next to the title. Hover or Tab to it for the kit, drive, motor, key specs and a product link.
- Stage 1 reads the drive's model numbers (U42.10 drive, U42.11 motor). The drive reports the motor only as a
  number, and the manual has no table of names, so names are added as real drives are read.
- Parts list ([HARDWARE.md](HARDWARE.md)) and the 3D-print files (STEP).

## v0.3.6 (21 Nov; simulator)
- Drag and Non-Newtonian: no more rumble at the end of big, fast strokes. They now only let go at once when
  flung (8-16 rad/s), and unload more gently otherwise.
- **Full-power unlock** on the Safety panel, with a warning: up to 100 % of rated torque in the 12 effects that
  stay stable there. Never saved.
- Torque-filter (C01.03) test: 200 or 400 Hz for one session, put back on Disconnect.

## v0.3.5 (20 Nov; simulator)
- Safe Dial opens every time, from any starting angle (it only opened once, and not after the Flywheel had
  wound the knob ~7000°). A wobble on the edge of a number no longer scrambles it.

## v0.3.4 (20 Nov; simulator)
- Drag rumbled at every stroke end: its hold let go in 3 ms steps and the knob bounced at ~30 Hz.
  Now it eases off gently while the hand eases off.

## v0.3.3 (19 Nov; simulator, after a bench session)
- Light-finger rumble in Drag and Gear Backlash (caused by v0.3.2's on/off energy check) fixed with a softer
  design. Gear Backlash tooth clack; stronger load drag; gears never drawn overlapping.
- Safe Dial's lock click did nothing on a real drive (the server dropped the command). Fixed, and a test now
  checks every command the page can send.

## v0.3.2 (19 Nov; simulator, after a bench session)
- **Found: the drive's "switched off by itself" was this app.** After one lost frame it sent "shutdown".
  It now resends the last frame.
- One-button ENABLE after the bring-up wizard.
- Flywheel at 0 % friction keeps spinning, and the knob matches the screen. Real gear teeth on Gear Backlash.

## v0.3.1 (19 Nov; simulator, after a bench session)
- **Safety fix:** changing effect while the knob spun fast could run the new effect away. Torque now stays off
  until the knob slows below 5 rpm.
- Non-Newtonian lock-up chatter, Magnet after a full turn, steadier readouts, Flywheel picture follows the knob,
  Safe Dial rebuilt with proper combination rules.

## v0.3.0 (19 Nov; simulator)
- Drag rebuilt as "honey" (a stiff spring in series with a thick fluid, no spring-back); new Non-Newtonian.
- **Drone Arm:** hold one arm of a virtual drone and tune its PID by feel. Crash = torque off.
- Five new effects: Menu List, Radio Tuner, Bungee, Gear Backlash, Safe Dial.
- C06.20 runaway protection is always off for the session and put back on Disconnect.
- The A6 fault table is built straight from the manufacturer's manual.

## v0.2.x (18-19 Nov; first bench sessions)
- v0.2.15: experimental speed mode (later hidden).
- v0.2.14: Learn PID integral wind-up fixed; the simulator gets the measured motor friction.
- v0.2.12: MIT licence; Drag up to 200 %.
- v0.2.11: Click sharpness for Notches, Rotary Switch and Ratchet.
- v0.2.7-v0.2.10: one Start button after the wizard; effects start at full strength straight away; the page
  reloads itself when the server restarts.
- v0.2.6: Magnet Ends can't park in the middle.
- v0.2.5: Non-Newtonian buzz fix.
- v0.2.4: clean Disconnect (no ErC1.2 fault) by following the known-good EtherCAT shutdown order.
- v0.2.3: **measured** the drive's ~4 ms response delay from a recording; the simulator now includes it and
  every effect's limits were reset around it.
- v0.2.2: settings ledger with verified put-back, 1 kHz recorder and black box, torque meter, bring-up wizard.
- v0.2.1: first session on the real drive.
- v0.2: live link to the drive (three stages), fake drive, Python copy of the maths, tests.

## v0.1 (17-18 Nov; simulator)
- Simulator with 12 effects plus Sing, and the safety rules.
