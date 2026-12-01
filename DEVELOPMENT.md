# How it was built: the update and bug-fix loop

Haptic Knob Lab was built in five days (17-21 November 2026) by someone who isn't a programmer, directing AI
coding assistants in plain English, with one servo on the bench. This page describes the loop that made that
work. Every version in [CHANGELOG.md](CHANGELOG.md) went round it.

## The loop

1. **Feel it on the bench and say what's wrong in plain words.** For example: "Drag still rumbles at the ends",
   "the knob should match the screen", "give me 100 % power so I can see what's possible".
2. **Record it.** The app has a 1 kHz recorder and a black box that saves the last seconds automatically
   whenever the drive is stopped by a safety check. A recording shows exactly what the motor was told and
   what it did, millisecond by millisecond.
3. **Reproduce it in the simulator before fixing it.** The simulator was tuned to the real motor using
   measurements from recordings: the drive answers torque commands about 4 ms late, and the motor's static
   friction is about 0.045 N·m. A fix only counts once the simulator shows the same problem the bench did.
4. **Fix it, then run every study.** Each bug left behind a study in `live/tools/` that recreates it: hard
   pushes, light fingers, back-and-forth strokes, flicks, mode changes while spinning. Every new version has
   to pass all of them, not just the one for the current bug.
5. **Check the whole live pipeline against a fake drive** (`fake_e2e.py`) and the EtherCAT code against a
   mock (`mock_ecat_test.py`).
6. **Back to the bench.** Only the real motor decides whether it feels right.

## Lessons worth passing on

- **Suspect your own code first.** The drive seemed to "switch itself off" now and then. It was the app: after a
  single lost network frame it sent a "shutdown" command. Once it resent the last frame instead, the problem was gone.
- **Delay sets the limits.** With a 4 ms round trip, damping sent from a PC can't go above about
  0.06 N·m per rad/s without buzzing. Several effects were redesigned around that instead of fighting it.
- **Never fix a delayed loop with an on/off switch.** A check that switched torque between full and zero caused
  a 65-70 Hz rumble under a light finger.
- **Test the human as well as the motor.** A shaky hand, a light touch, a firm grip and a flick each found bugs
  that a steady simulated hand never did.
- **"Quiet at default settings" isn't "quiet".** Every slider gets tested at its limits before a mode is called done.
- **Drive settings written over EtherCAT are permanent on this drive.** Anything the app changes is recorded
  before the change and put back afterwards, with a read-back to prove it.

## Reporting a problem

Open a GitHub issue with:
- the version (top left of the app);
- the effect and its slider settings;
- what you felt, in plain words;
- a recording if you can make one (the **Record** button), or the black box file from `live/recordings/`.
