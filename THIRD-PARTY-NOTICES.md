# Third-party software

Haptic Knob Lab itself is MIT licensed (see `LICENSE`).

**Included in this repository (since v0.6.0, 5 Dec 2026):**

| Component | Used for | Licence | Where |
|---|---|---|---|
| three.js r180 (`app/vendor/three/three.module.min.js`, `three.core.min.js`, unmodified) | The 3-D view of the Marble Maze game | MIT, Copyright 2010-2025 three.js authors (full text in `app/vendor/three/LICENSE`) | https://github.com/mrdoob/three.js |

**Not included; the live mode needs these, installed separately:**

| Component | Used for | Licence | Where |
|---|---|---|---|
| pysoem 1.1.13 | Python access to EtherCAT | MIT | https://github.com/bnjmnp/pysoem |
| SOEM (built into pysoem: 1.4.0 plus later fixes, commit `f8cb60b`, 4 Jun 2025) | The EtherCAT master | GPL v2 with a linking exception | https://github.com/bnjmnp/SOEM/tree/f8cb60b05f74e2329e2153640948bb2cef882449 |
| Npcap | Raw network access on Windows | Npcap licence (free for personal use; no redistribution without an OEM licence) | https://npcap.com (each user installs it) |

**If you package this as an EXE that includes pysoem:** the SOEM licence lets the EXE stay under MIT, but the SOEM source must be offered (the link above does that). SOEM's licence also says distributing an EtherCAT master needs an EtherCAT Master License from Beckhoff Automation; check that before shipping commercially. Do not bundle Npcap.

**Security note (18 Nov 2026):** RT-Labs advisory RRTL-260921-1 lists six vulnerabilities in every SOEM before 2.0.1, so the copy in pysoem 1.1.13 too. They need a malicious device on the EtherCAT cable. Keep the EtherCAT port on its own cable to your own drives.
