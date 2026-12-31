"""Finds better habits from what `habits.mjs` has written: `python habits.py <mode> <folder> <width>`. It fits a hill to all matches so far and moves the middle a little up it."""
import json, os, sys, glob
import numpy as np
mode, folder, wide = sys.argv[1], sys.argv[2], float(sys.argv[3])
R = []
for f in glob.glob(f'{folder}/data/*.jsonl'):
    for l in open(f):
        try: R.append(json.loads(l))
        except ValueError: pass  # Somebody is still writing it.
keys = json.load(open(f'{folder}/keys.json'))
m = np.array(json.load(open(f'{folder}/middle.json')))
if mode == 'infected':
    X = np.array([r['x'] for r in R]); y = np.array([r['y'] for r in R], float)
    who = [r['map'] + r['kind'] for r in R]
    for w in set(who):
        k = np.array([q == w for q in who]); y[k] -= y[k].mean()
    F = np.hstack([X, X ** 2])
else:
    a, b = np.array([r['x'][0] for r in R]), np.array([r['x'][1] for r in R])
    d = lambda k: np.array([r[k][0] - r[k][1] for r in R], float)
    y = d('score') / (30 if mode == 'hill' else 1) + d('broke') * 0.02
    F = np.hstack([a - b, a ** 2 - b ** 2])
n = len(m)
mid = F.mean(0) if mode == 'infected' else np.zeros(2 * n); s = F.std(0); Z = (F - mid) / s
# What nobody knows yet counts as nothing. The noise says how sure one can be.
noise = y.var(); prior = noise * 0.0025
A = Z.T @ Z / noise + np.eye(2 * n) / prior
b = np.linalg.solve(A, Z.T @ y / noise); se = np.sqrt(np.diag(np.linalg.inv(A)))
b /= s; se /= s
lin, bend = b[:n], np.minimum(b[n:], 0) - 1e-9
slope = lin + 2 * b[n:] * m
new = np.clip(np.where(b[n:] < 0, -lin / (2 * bend), m + np.sign(slope) * 9), m - wide, m + wide)
# Only as far as one can be sure.
sure = np.clip(np.abs(slope) / np.sqrt(se[:n] ** 2 + (2 * m * se[n:]) ** 2) / 2, 0, 1)
new = np.clip(m + (new - m) * sure, -1.5, 1.5)
at = lambda v: float(lin @ v + b[n:] @ v ** 2)
print(len(R), 'samples, y sd %.2f, promised gain over the old bots: now %.3f, next %.3f' % (y.std(), at(m), at(new)))
for i in np.argsort(-np.abs(slope / se[:n])): print(f'{keys[i]:8s} slope {slope[i]:+.3f} ({slope[i]/se[i]:+.1f} se)  {np.exp(m[i]):.2f} -> {np.exp(new[i]):.2f}')
json.dump(list(map(float, new)), open(f'{folder}/middle.json.new', 'w')); os.replace(f'{folder}/middle.json.new', f'{folder}/middle.json')
json.dump({k: round(float(np.exp(v)), 3) for k, v in zip(keys, new)}, open(f'{folder}/habits.json', 'w'))
