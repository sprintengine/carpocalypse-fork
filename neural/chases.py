"""Finds better habits for one side of infected from what `chases.mjs` has written: `python chases.py <hunting|hunted> <folder> <width>`. It fits one hill for all vehicles and a small one on top of it for each of them, and moves their middles a little up it."""
import json, os, sys, glob
import numpy as np
side, folder, wide = sys.argv[1], sys.argv[2], float(sys.argv[3])
R = []
for f in glob.glob(f'{folder}/data/{side}-*.jsonl'):
    for l in open(f):
        try: R.append(json.loads(l))
        except ValueError: pass  # Somebody is still writing it.
keys = json.load(open(f'{folder}/keys.json'))[side]
mid = json.load(open(f'{folder}/{side}.json'))
kinds = sorted(mid); n = len(keys)
X = np.array([r['x'] for r in R]); kind = np.array([r['kind'] for r in R]); place = np.array([r['map'] + r['kind'] for r in R])
if side == 'hunting':
    # What counts is how many they caught for the chance that they had.
    chance = np.array([r['chance'] for r in R]); y = np.array([r['caught'] for r in R], float)
    keep = chance > 0.05; X, kind, place, chance, y = X[keep], kind[keep], place[keep], chance[keep], y[keep]
    w = np.sqrt(chance)
    rate = y.sum() / chance.sum()
    for p in set(place): k = place == p; y[k] = (y[k] - chance[k] * y[k].sum() / chance[k].sum()) / w[k] / rate
else:
    y = np.array([r['lasted'] for r in R], float); w = np.ones(len(y)); rate = y.mean()
    for p in set(place): k = place == p; y[k] = (y[k] - y[k].mean()) / rate
F = np.hstack([X, X ** 2]); avg = (F * w[:, None] ** 2).sum(0) / (w ** 2).sum(); s = F.std(0)
Z = (F - avg) / s * w[:, None]
cols = [Z] + [Z * (kind == k)[:, None] for k in kinds]
A = np.hstack(cols); noise = y.var()
# What nobody knows yet counts as nothing, and a vehicle is like the others until it shows that it is not.
prior = np.concatenate([np.full(2 * n, 0.03 ** 2)] + [np.full(2 * n, 0.015 ** 2)] * len(kinds))
V = np.linalg.inv(A.T @ A / noise + np.diag(1 / prior)); b = V @ (A.T @ y / noise)
print(f'{side}: {len(y)} samples, rate {rate:.2f}')
new, told = {}, {}
for i, k in enumerate(kinds):
    P = np.zeros((2 * n, A.shape[1])); P[:, :2 * n] = np.eye(2 * n); P[:, 2 * n * (i + 1):2 * n * (i + 2)] = np.eye(2 * n)
    c = P @ b / s; C = (P @ V @ P.T) / np.outer(s, s)
    m = np.array(mid[k]); lin, bend = c[:n], np.minimum(c[n:], 0) - 1e-9
    slope = lin + 2 * c[n:] * m
    se = np.sqrt(np.diag(C)[:n] + 4 * m * np.diag(C[:n, n:]) + 4 * m ** 2 * np.diag(C)[n:])
    to = np.clip(np.where(c[n:] < 0, -lin / (2 * bend), m + np.sign(slope) * 9), m - wide, m + wide)
    # Only as far as one can be sure.
    to = np.clip(m + (to - m) * np.clip(np.abs(slope) / se / 2, 0, 1), -1.8, 1.8)
    at = lambda v: float(c[:n] @ v + c[n:] @ v ** 2)
    print(f'{k:7s} promised gain {at(to) - at(m):+.3f} |', ', '.join(f'{keys[j]} {np.exp(m[j]):.2f}>{np.exp(to[j]):.2f} ({slope[j] / se[j]:+.1f})' for j in np.argsort(-np.abs(slope / se))[:7]))
    new[k] = [round(float(v), 4) for v in to]; told[k] = {q: round(float(np.exp(v)), 2) for q, v in zip(keys, to)}
json.dump(new, open(f'{folder}/{side}.json.new', 'w')); os.replace(f'{folder}/{side}.json.new', f'{folder}/{side}.json')
json.dump(told, open(f'{folder}/{side}-habits.json', 'w'))
