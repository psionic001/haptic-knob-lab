# Hardware (bill of materials)

What Haptic Knob Lab was built and tested on. Tested on one bench drive under Windows 11.
Linux and Raspberry Pi are untested.

## Servo (STEPPERONLINE)

| Qty | Part | Model | Notes |
|---|---|---|---|
| 1 | A6 Series 750W EtherCAT AC Servo Motor Kit, 3000 rpm, 2.39 N·m, with brake, 17-bit absolute encoder, IP67 | **A6-EC750H2B1-M17** | [STEPPERONLINE product page](https://www.omc-stepperonline.com/a6-series-750w-ethercat-ac-servo-motor-kit-3000rpm-2-39nm-w-brake-17-bit-absolute-encoder-ip67-a6-ec750h2b1-m17). The kit is what the app was tested on. |

The kit contains:
- 1 × **A6-750EC**: 750 W EtherCAT AC servo drive (single-phase 220 VAC);
- 1 × **A6M80-750H2B1-M17**: 750 W servo motor, 80 mm flange, 24 V holding brake;
- 1 × **AS7-C-PWB075-3.0**: 3.0 m motor cable;
- 1 × **AS7-C-ENC076-3.0**: 3.0 m encoder cable.

Other versions of the same kit, not tested with this app:
- **A6-EC750H2A1-M17**: no brake. The knob doesn't need the brake.
- **-STO** versions: add Safe Torque Off.

## Also needed

| Qty | Part | Notes |
|---|---|---|
| 1 | 24 V DC supply for the motor brake | Tested with a Mean Well NDR-120-24 (DIN rail). Only needed for the braked motor. |
| 1 | Windows PC with a spare wired Ethernet port | Tested on an Intel I225-V port, used only for the drive. The app needs Npcap. |
| 1 | Ethernet cable, PC to the drive's EtherCAT IN port | Exactly one EtherCAT device on the cable. The app refuses to start if it finds more. |
| 1 | Mains supply to the drive | Have it wired by a licensed electrician. |
| 1 | 3D-printed motor bracket (80 mm flange) and knob | Printed in ASA. |

### For the Two knob demo

A second kit, bracket and knob, and a short Ethernet cable from drive 1's EtherCAT OUT port to drive 2's IN port.
Exactly two drives on the cable; knob A is drive 1, the one nearest the PC. Use a small, round, smooth knob on
each shaft.

## 3D printing

Files in [`3D-print-files/`](3D-print-files/): `Motor bracket (80 mm flange).STEP` and `Knob.STEP`.

- **Material:** ASA.
- **Infill:** 50 %.
- **Walls:** 6 or more, so the hub around the shaft is solid.
- **Shaft bore and keyway:** these printed very tight on my printer. Open both up by about 0.2 mm before
  printing, or ream after. Revised files will follow once I've reprinted and tested them.
- **Knob shape (safety):** use a small, round, smooth knob. Nothing that can catch clothing, hair or jewellery,
  hit a hand, or trap a finger or any other body part against the bench: no lever, arm, handle, pointer or spokes,
  and no protruding screws. The motor can turn it suddenly and hard.
- The knob is keyed onto the motor shaft.

## Credit

App by psionic001 on GitHub. Servo hardware by STEPPERONLINE.
