"""Build live/a6_faults.json straight from the StepperOnline A6-EC manual (19 Nov 2026).

Source: "A6-EC series servo drive manual", data code C2312010XXX, version A00, chapter 10:
  Table 10-1 List of factory fault codes, Table 10-2 List of factory alarm codes, Table 10-3 List of bus fault codes.

Usage (from the live folder):
  python tools\\build_a6_faults.py [path\\to\\A6-EC_series_servo_drive_manual.pdf]
Reads the text copy beside the PDF (A6-EC_series_servo_drive_manual.txt). Checked 19 Nov 2026 against the PDF pages.
"""
import json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'a6_faults.json')
DEFAULT_PDF = os.path.normpath(os.path.join(HERE, '..', '..', '..', '13-StepperOnline-A6', 'manuals',
                                            'A6-EC_series_servo_drive_manual.pdf'))
CODE_LINE = re.compile(r'^(?:\s*Class \d)?\s+((?:Er|AL)[0-9A-F]{2}\.\d|xxnr)\s+(.*?)\s*'
                       r'(0x[0-9A-F]+)\s+(0x[0-9A-F]+|-)\s+(Non-resettable|Resettable)\s*$')
BUS_LINE = re.compile(r'^\s*(\d+)\s+(0x[0-9A-F]{4})\s+(.+?)\s*$')
JUNK = re.compile(r'^\s*(\d+|.*Troubleshooting.*|Bus Fault|Fault.*|Group.*|Code.*|\(\d0\d?3F\)|\(203F\)\s*\(603F\)|'
                  r'\(603F\)|\(203F\)|Class \d)\s*$')


def manual_text(pdf):
    # Use the text copy kept beside the manual: Poppler 25.07's -layout output shifts this table's columns
    # against each other (codes land on the wrong rows), which would silently give wrong data.
    txt = os.path.splitext(pdf)[0] + '.txt'
    with open(txt, encoding='utf-8', errors='replace') as f:
        return f.read().splitlines()


def parse(lines):
    i0 = next(i for i, l in enumerate(lines) if 'Table 10-1 List of factory fault codes' in l)
    i3 = next(i for i in range(i0, len(lines)) if 'Table 10-3 List of bus fault codes' in lines[i])
    i4 = next(i for i in range(i3, len(lines)) if 'Table 10-4' in lines[i])
    rows, pending = [], []       # pending = name lines that start the NEXT entry
    for l in lines[i0 + 1:i3]:
        if 'Table 10-2' in l or not l.strip():
            continue
        m = CODE_LINE.match(l)
        if m:
            er, mid, panel, bus, res = m.groups()
            name = ' '.join(pending + ([mid] if mid else []))
            rows.append({'er': er, 'name': name, 'panel': panel, 'bus': bus, 'resettable': res == 'Resettable'})
            pending = []
            continue
        frag = re.sub(r'^\s*Class \d\s+', '', l).strip()
        if JUNK.match(l) or not frag or frag.startswith(('Alarm', 'Fault', 'Bus Fault', 'Group', 'Code')):
            continue
        # A fragment starting with a lower-case letter or '(' continues an open name (one already started above
        # the next code line, or else the entry just read); a capital starts the next entry's name.
        if frag[0].islower() or frag[0] == '(':
            if pending:
                pending.append(frag)
            elif rows:
                rows[-1]['name'] += ' ' + frag
        else:
            pending.append(frag)
    bus_names = {}
    for l in lines[i3 + 1:i4]:
        m = BUS_LINE.match(l)
        if m:
            bus_names['0x%04x' % int(m.group(2), 16)] = m.group(3)
    return rows, bus_names


def main():
    pdf = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_PDF
    rows, bus_names = parse(manual_text(pdf))
    for r in rows:
        r['name'] = re.sub(r'\s+', ' ', r['name']).replace('locked- rotor', 'locked-rotor').strip()
    by_panel, by_bus = {}, {}
    for r in rows:
        if r['er'] == 'xxnr':
            continue
        by_panel['0x%03x' % int(r['panel'], 16)] = {'er': r['er'], 'name': r['name'], 'resettable': r['resettable'],
                                                  'bus': r['bus'] if r['bus'] == '-' else '0x%04X' % int(r['bus'], 16)}
        if r['bus'] != '-':
            by_bus.setdefault('0x%04X' % int(r['bus'], 16), []).append(r['er'])
    out = {'source': 'StepperOnline A6-EC series servo drive manual (data code C2312010XXX, version A00), '
                     'chapter 10: Tables 10-1 (faults), 10-2 (alarms), 10-3 (bus fault codes). '
                     'Built by tools/build_a6_faults.py.',
           'byPanel': by_panel, 'byBus': by_bus, 'busNames': bus_names}
    with open(OUT, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(out, f, indent=1, ensure_ascii=False)
        f.write('\n')
    print('%d fault/alarm codes, %d bus codes, %d bus names -> %s' % (len(by_panel), len(by_bus), len(bus_names), OUT))
    for r in rows:
        print('  %-7s %-6s %-7s %-15s %s' % (r['er'], r['panel'], r['bus'], 'resettable' if r['resettable'] else 'POWER CYCLE', r['name']))


if __name__ == '__main__':
    main()
