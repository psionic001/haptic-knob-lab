"""Non-Newtonian spin + flick check (18 Nov 2026): spin at 30/120/300 rpm with a firm hand, let go;
the knob must stop dead (after letting go ~0 rpm). Simulated motor with the 4 ms drive delay."""
import math, sys
sys.path.insert(0, __import__('os').path.dirname(__file__))
import ratchet_feel as rf
for cap, pr in [(13, {}), (13, {'base': 100}), (13, {'base': 100, 'thick': 100, 'shock': 100}), (30, {'base': 100, 'thick': 100, 'shock': 100}), (50, {'thick': 100, 'shock': 100}), (50, {'base': 100, 'thick': 100, 'shock': 100})]:
    for rpm in (30, 120, 300):
        o = rf.drive('nonnewt', pr, [(0.3, rpm * 6 * 0.3, True), (1.0, rpm * 6, True), (1.5, 0, False)], cap=cap, grip=6)
        mean = sum(r[1] for r in o[600:1300]) / 700
        tail = o[-700:]; vib = math.sqrt(sum(r[4] ** 2 for r in tail) / len(tail)) * 9.549
        flips = sum(1 for i in range(601, 2800) if o[i][1] * o[i-1][1] < 0)
        print('cap %2d %-40s %3d rpm: resist %6.2f %% rated, torque flips %3d, after letting go %.2f rpm' % (cap, pr, rpm, mean, flips, vib))
# flick: sudden jump in hand speed
for cap in (13, 30):
    o = rf.drive('nonnewt', {'shock': 100}, [(0.5, 0, True), (0.15, 600, True), (1.5, 0, False)], cap=cap, grip=6)
    pk = min(r[1] for r in o[500:650]); tail = o[-700:]; vib = math.sqrt(sum(r[4] ** 2 for r in tail) / len(tail)) * 9.549
    print('flick cap %d shock 100: peak resist %.1f %% rated, after %.2f rpm' % (cap, pk, vib))
