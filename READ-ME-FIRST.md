# Haptic Knob Lab: read me first

A demo that turns one EtherCAT servo (built on a StepperOnline A6-EC drive + A6M80-750 motor) into a
haptic knob: detents, end stops, springs, drag, a flywheel and more, in a browser page.

**Created by psionic001 on GitHub.**

**Status (Dec 2026):** run on one real A6 bench drive on Windows 11. **Linux and Raspberry Pi: never tested.**

## Before you connect a drive
1. **ONE drive only, on its own cable.** The app refuses to start if it finds more than one EtherCAT device.
   Never point it at a motion rig.
2. Motor clamped, with only a small, round, smooth knob on the shaft: no lever, arm, handle or pointer, nothing
   that can catch clothing or hair, hit a hand, or trap a finger or other body part against the bench.
   The drive's mains switch within reach.
3. Close any other EtherCAT master (a motion-control program, TwinCAT, vendor tools).
4. **The app changes one drive setting: C06.20 runaway protection = 0 (off)** while it runs, because a
   hand turning against the motor trips Er06.0. On the A6 an SDO write **is kept after a power cycle**, so
   the original value is saved to `live/drive_changes.json` first and written back (and read back) on
   Disconnect or when the server window closes. If that fails, a red banner and a
   "Put back drive settings" button appear at the next connection.
5. Torque is capped at 50 % of rated in the code (`HARD_CAP_PCT`) unless you tick the full-power unlock on the
   Safety panel (up to 100 % in 12 effects; never saved). The cap slider sets 60E0h/60E1h each cycle.
6. First connection: use the **bring-up wizard** in the Drive link panel. It walks through read-only
   stage 1, direction, counts per turn, the 1 kHz link in SAFE-OP, then first torque at a 5 % cap.

## Running it
Windows: double-click `Start Haptic Knob Lab LIVE.bat` (needs Python 3.12, `pip install pysoem`, Npcap).

Linux / Raspberry Pi (untested):
```
pip install pysoem          # may compile from source on a Pi (needs build tools)
cd live
sudo python3 server.py      # root is needed for raw EtherCAT and real-time priority
```
then open http://127.0.0.1:8794 on the same machine. The adapter list shows Linux names (eth0 ...).

Known Pi risks: a stock (non-RT) kernel may miss 1 kHz cycles; the app stops the drive if a cycle is more
than 20 ms late, so expect false stops rather than runaway. The page is graphics-heavy for the Pi's browser.
The server only listens on 127.0.0.1.

## Without hardware
`app/index.html` opened directly is a pure simulator. The Drive link panel also has a **Fake drive** for
practising the wizard. Tests: `python live/tools/mock_ecat_test.py`, `fake_e2e.py`, `reverse_test.py`,
`parity_test.py` (needs node for the last).

See [README.md](README.md) for how it works and the safety rules, [HARDWARE.md](HARDWARE.md) for parts and
printing, and [DEVELOPMENT.md](DEVELOPMENT.md) for how it was built and tested.
