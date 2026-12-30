"""What each add-on is worth to each character, from the lines of `outfits.mjs`: `python pick_outfits.py <outfits.json> <lines>...`. It adds the best sets to the json, for every map."""
import json, os, sys, numpy as np

SLOTS = {'tyres': ['chained', 'solid', 'soft'], 'engine': ['charger', 'tank', 'daredevil', 'redline'], 'body': ['ram', 'rack', 'wings', 'magnet', 'jack'], 'move': ['other']}
SECOND = 2.6  # A second on the road is about 26 metres, and ten metres are a point.
to, *files = sys.argv[1:]
rows = [json.loads(l) for f in files for l in open(f) if l.startswith('{')]
best = json.load(open(to)) if os.path.exists(to) else {}
for m in sorted({r['map'] for r in rows}):
    for who in sorted({r['who'] for r in rows}):
        kind = next(r['kind'] for r in rows if r['who'] == who)
        here = [r for r in rows if r['map'] == m and r['kind'] == kind]
        # Everybody in that kind of vehicle says what an add-on does to the time. What it does for the style is theirs alone, but steadier with a part of the others'.
        w = np.array([1.0 if r['who'] == who else 0.35 for r in here])
        x = np.array([[1.0] + [float(r.get(s) == a) for s in SLOTS for a in SLOTS[s]] for r in here])
        y = np.array([r['points'] - SECOND * r['time'] for r in here]); y = np.clip(y - np.median(y), -150, 150)
        q = x.T * w
        cost = np.diag([0.0] + [4.0] * (x.shape[1] - 1))  # It takes a few races before anybody believes in an add-on.
        b = np.linalg.solve(q @ x + cost, q @ y)
        left = y - x @ b; err = np.sqrt((w * left ** 2).sum() / w.sum() * np.diag(np.linalg.inv(q @ x + cost)))
        fit, say, k = {}, [], 1
        for s, all_ in SLOTS.items():
            v = b[k:k + len(all_)]; e = err[k:k + len(all_)]; k += len(all_); i = int(np.argmax(v))
            if v[i] > 0: fit[s] = all_[i]
            say.append(f'{all_[i] if v[i] > 0 else "-"} {max(v[i], 0):.0f}±{e[i]:.0f}')
        best.setdefault(m, {})[str(who)] = fit
        print(m, next(r['name'] for r in here if r['who'] == who), kind, len(here), ' | '.join(say))
json.dump(best, open(to, 'w'), indent=1)
