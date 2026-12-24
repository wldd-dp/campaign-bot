#!/usr/bin/env python3
"""Proof check (user, 25 Dec 2026): run this BEFORE writing final rows on the dashboard.
A live link that is not in the request's own thread (Slack) and not a reply to the request (WhatsApp)
needs its proof in Notes ("Proof: ..."). Without proof the row may not be "Claude checked": it becomes "To check".

  python3 checks/proof.py rows.json slack.json whatsapp.json [out.json]

Each file = a list of rows without the header (sheet values), columns as in the sheets "Requests" (A-T), "Slack log", "WhatsApp log".
Prints every row that has no proof; with out.json it also writes the rows, with Match set to "To check" on those."""
import json, re, sys

def code(u):
    m = re.search(r'/(?:p|reels?|tv|stories/[^/]+)/([\w-]+)', str(u or ''))
    return m.group(1) if m else ''

def cell(r, i):
    return str(r[i]) if len(r) > i and r[i] is not None else ''

def load(f):
    j = json.load(open(f))
    return j['values'] if isinstance(j, dict) else j

def thread(s):                                   # Slack log: Key "channel|ts", Thread (column J)
    return cell(s, 9).split('|')[-1].strip() or cell(s, 0).split('|')[-1]

def check(rows, slack, wa):
    by_ts = {cell(s, 0).split('|')[-1]: s for s in slack}
    by_key = {cell(w, 0): w for w in wa}
    bad = []
    for r in rows:
        c = code(cell(r, 5))
        if not c or not cell(r, 0) or cell(r, 14) == 'To check' or re.search(r'\bProof: \S', cell(r, 19)):
            continue                             # no link, no request, already open, or proof is written
        m = re.search(r'/p(\d{10})(\d{6})', cell(r, 16))
        if m:                                    # Slack: same thread?
            ts = m.group(1) + '.' + m.group(2)
            own = thread(by_ts[ts]) if ts in by_ts else ts
            ok = any(c in cell(s, 5) + cell(s, 6) and thread(s) == own for s in slack)
        else:                                    # WhatsApp: a reply to a message of the requester sent at the request's minute?
            when, who = cell(r, 0).replace('\n', ' '), cell(r, 15).split(' ')[0].lower()
            ok = False
            for w in wa:
                if c in cell(w, 4):
                    p = by_key.get(cell(w, 9))
                    if p and cell(p, 1) == when and who and cell(p, 3).lower().startswith(who):
                        ok = True
        if not ok:
            bad.append(r)
    return bad

if __name__ == '__main__':
    rows, slack, wa = (load(f) for f in sys.argv[1:4])
    bad = check(rows, slack, wa)
    for r in bad:
        print('NO PROOF |', cell(r, 0).replace('\n', ' '), '|', cell(r, 2), '|', cell(r, 3), '|', cell(r, 5))
        r += [''] * (20 - len(r)); r[14] = 'To check'
    print(len(bad), 'rows without proof, of', len(rows))
    if len(sys.argv) > 4:
        json.dump(rows, open(sys.argv[4], 'w'), ensure_ascii=False)
    sys.exit(1 if bad else 0)
