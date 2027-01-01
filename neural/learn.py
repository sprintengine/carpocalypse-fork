"""Teaches the driver by trial and error (PPO). It starts the gyms, and saves what was learned so that it can go on after a stop."""
import argparse, json, os, struct, subprocess, time
import numpy as np, jax, jax.numpy as jnp

p = argparse.ArgumentParser()
p.add_argument('--gym', required=True); p.add_argument('--keep', required=True)
p.add_argument('--map', default='canyon,snowpark,cauldron,jungle,stormcoast,carnival,runaway'); p.add_argument('--kind', default='buggy,jeep,bike,truck,tanker')
p.add_argument('--gyms', type=int, default=4); p.add_argument('--races', type=int, default=7); p.add_argument('--each', type=int, default=6)
p.add_argument('--long', type=int, default=256); p.add_argument('--rounds', type=int, default=10**9)
p.add_argument('--rate', type=float, default=3e-4); p.add_argument('--gamma', type=float, default=0.993)
p.add_argument('--minutes', type=float, default=1e9, help='stops after so many minutes'); p.add_argument('--crowd', type=int, default=0, help='how many of three races have traffic'); p.add_argument('--wide', type=int, default=192); p.add_argument('--steps', type=float, default=4e7, help='the rate falls to a tenth over so many decisions')
p.add_argument('--live', default=os.environ.get('NEURAL_LIVE'), help='a folder where the page with the graph reads every round'); p.add_argument('--game', default='race', help='which game this is practice for. Only the graph uses it')
p.add_argument('--sees', type=int, help='how many things it sees. The gym knows it'); p.add_argument('--shy', type=float, default=0, help='how much it holds back from the buttons at first, for one that corrects another driver')
p.add_argument('--spread', type=float, default=-0.5); p.add_argument('--least', type=float, default=-1.4)
p.add_argument('--anchor', type=float, default=0, help='what it costs to change what another driver wants, for one that corrects it'); p.add_argument('--batch', type=int, default=2048)
p.add_argument('--brain', help='a packed net of the game, such as src/learned/brains/canyon-jeep.bin, to start from when nothing is saved in the folder'); p.add_argument('--warm', type=int, default=6, help='for so many rounds after that it only learns to tell how well it does')
a = p.parse_args()
if not a.sees: a.sees = int(subprocess.check_output(['node', a.gym, 'sees']))
SEES, DOES, LAM, CLIP, EPOCHS, BATCH = a.sees, 6, 0.95, 0.2, 5, a.batch
LEAST = a.least  # It never stops trying things out altogether.
NAMES = a.map.split(',') + a.kind.split(',')
KINDS = a.kind.split(','); MOST = max(KINDS, key=KINDS.count)
WHO = MOST if KINDS.count(MOST) * 2 > len(KINDS) else 'all'  # who this practice is for, if it is for one vehicle
MAPS = len(a.map.split(','))
N, T = a.races * a.each, a.long
os.makedirs(a.keep, exist_ok=True)
rng = np.random.default_rng(int(time.time()))

def layer(n, m, gain):
    q, _ = np.linalg.qr(rng.normal(size=(max(n, m), max(n, m))))
    return {'w': jnp.asarray(q[:m, :n] * gain, jnp.float32), 'b': jnp.zeros(m, jnp.float32)}
def mlp(sizes, last): return [layer(n, m, last if i == len(sizes) - 2 else 1.4) for i, (n, m) in enumerate(zip(sizes, sizes[1:]))]
def run(net, x):
    for l in net[:-1]: x = jnp.tanh(x @ l['w'].T + l['b'])
    return x @ net[-1]['w'].T + net[-1]['b']

zeros = lambda t: jax.tree.map(jnp.zeros_like, t)
params = {'pi': mlp([SEES, a.wide, 128, DOES], 0.01), 'v': mlp([SEES, 256, 256, 1], 1.0), 'spread': jnp.full(2, a.spread)}
params['pi'][-1]['b'] = params['pi'][-1]['b'].at[2:].set(-a.shy)
state = {'params': params, 'm': zeros(params), 'u': zeros(params), 't': 0, 'mean': np.zeros(SEES), 'var': np.ones(SEES), 'count': 1e-4, 'made': 0, 'hours': 0.0, 'round': 0}
SAVE = f'{a.keep}/state.npz'
if os.path.exists(SAVE):
    leaves, tree = jax.tree.flatten(state)
    f = np.load(SAVE)
    def grow(old, new):
        # It may see and do more things than when this was saved. It does not listen to those yet, and hardly does them.
        if old.shape == np.shape(new): return old
        out = np.zeros(np.shape(new), old.dtype); out[tuple(slice(0, k) for k in old.shape)] = old
        return out
    state = jax.tree.unflatten(tree, [grow(f[f'a{i}'], x) for i, x in enumerate(leaves)])
    pi = state['params']['pi'][-1]; does = [f[k] for k in f.files if f[k].shape[:1] < (DOES,) and f[k].ndim == 2 and f[k].shape[1] == 128]
    if does: pi['b'][does[0].shape[0]:] = -4
    was = len(f[[k for k in f.files if f[k].dtype == np.float64 and f[k].ndim == 1][0]])
    state['mean'][was:] = 0; state['var'][was:] = 1
    state = {k: (v.item() if k in ('t', 'count', 'made', 'hours', 'round') else v) for k, v in state.items()}
    print('goes on from round', state['round'], flush=True)
elif a.brain:
    # As `unpack.ts` reads it. What the learner knew about how well it does was never packed, so that starts from nothing.
    f = open(a.brain, 'rb'); many = lambda n, t=np.float32: np.frombuffer(f.read(n * np.dtype(t).itemsize), t).copy()
    sees, deep = many(2).astype(int); sizes = many(deep).astype(int); k = min(sees, SEES)
    state['mean'][:k] = many(sees)[:k]; state['var'][:k] = np.maximum(1e-6, many(sees)[:k].astype(float) ** 2 - 0.01); state['count'] = 5e5
    for l, n, m in zip(params['pi'], [sees, *sizes], sizes):
        most, b = many(1)[0], many(m); w = many(n * m, np.int16).reshape(m, n) / 32767 * most
        new = np.zeros(l['w'].shape, np.float32); new[:, :n] = w; l['w'], l['b'] = jnp.asarray(new), jnp.asarray(b)
    params['spread'] = jnp.full(2, -1.0); state['warm'] = a.warm
    print('starts from', a.brain, flush=True)
warm = state.pop('warm', 0)

def brain():
    pi = state['params']['pi']
    return {'mean': state['mean'].tolist(), 'std': np.sqrt(state['var'] + 0.01).tolist(), 'spread': np.exp(np.maximum(LEAST, np.asarray(state['params']['spread']))).tolist(),
            'layers': [{'w': np.asarray(l['w']).ravel().tolist(), 'b': np.asarray(l['b']).tolist()} for l in pi]}
def swap(path, write):
    write(path + '.new'); os.replace(path + '.new', path)
def dump(path): swap(path, lambda q: open(q, 'w').write(json.dumps({**brain(), 'made': state['made'], 'hours': state['hours'], 'round': state['round']})))
def save():
    def w(q):
        with open(q, 'wb') as f: np.savez(f, **{f'a{i}': np.asarray(x) for i, x in enumerate(jax.tree.leaves(state))})
    swap(SAVE, w); dump(f'{a.keep}/brain.json')

def show(row):
    # The graph must never stop the practice. The file is closed every time, so that others see each round at once.
    if not a.live: return
    where = a.map if ',' not in a.map else 'all'
    try:
        os.makedirs(a.live, exist_ok=True)
        with open(f'{a.live}/{a.game}-{where}-{WHO}.jsonl', 'a') as f: f.write(json.dumps({'at': int(time.time()), 'game': a.game, 'map': where, 'kind': WHO, **row}) + '\n')
    except OSError as e: print('the graph misses a round:', e, flush=True)

def loss(params, x, act, odd, adv, ret, ent):
    out = run(params['pi'], x)
    ls = jnp.clip(params['spread'], LEAST, 0.3)
    e = (act[:, :2] - out[:, :2]) / jnp.exp(ls)
    new = (-e * e / 2 - ls - 0.9189385332).sum(1)
    lp, ln = jax.nn.log_sigmoid(out[:, 2:]), jax.nn.log_sigmoid(-out[:, 2:])
    new += jnp.where(act[:, 2:] > 0.5, lp, ln).sum(1)
    ratio = jnp.exp(new - odd)
    gain = jnp.minimum(ratio * adv, jnp.clip(ratio, 1 - CLIP, 1 + CLIP) * adv).mean()
    on = jax.nn.sigmoid(out[:, 2:])
    many = ls.sum() - (on * lp + (1 - on) * ln).sum(1).mean()
    v = run(params['v'], x)[:, 0]
    # The wheel cannot turn further than all the way, so there is no use in asking for much more.
    far = (jnp.maximum(jnp.abs(out[:, :2]) - 1.2, 0) ** 2).mean()
    tie = jnp.square(out[:, :2]).mean() + 0.1 * on.mean()
    return -gain - ent * many + 0.5 * jnp.square(v - ret).mean() + 0.05 * far + a.anchor * tie, (odd - new).mean()

@jax.jit
def epoch(params, m, u, t, data, order, rate, ent, free):
    def one(c, idx):
        params, m, u, t = c
        x, act, odd, adv, ret = [d[idx] for d in data]
        adv = (adv - adv.mean()) / (adv.std() + 1e-8)
        g, kl = jax.grad(loss, has_aux=True)(params, x, act, odd, adv, ret, ent)
        g = {k: q if k == 'v' else jax.tree.map(lambda x: x * free, q) for k, q in g.items()}
        norm = jnp.sqrt(sum(jnp.square(q).sum() for q in jax.tree.leaves(g)))
        g = jax.tree.map(lambda q: q * jnp.minimum(1, 0.5 / (norm + 1e-8)), g)
        t = t + 1
        m = jax.tree.map(lambda a, b: 0.9 * a + 0.1 * b, m, g)
        u = jax.tree.map(lambda a, b: 0.999 * a + 0.001 * b * b, u, g)
        params = jax.tree.map(lambda q, a, b: q - rate * (a / (1 - 0.9 ** t)) / (jnp.sqrt(b / (1 - 0.999 ** t)) + 1e-5), params, m, u)
        return (params, m, u, t), kl
    (params, m, u, t), kl = jax.lax.scan(one, (params, m, u, t), order)
    return params, m, u, kl[-1]
value = jax.jit(lambda p, x: run(p, x)[..., 0])
norm = lambda x: np.clip((x - state['mean']) / np.sqrt(state['var'] + 0.01), -6, 6).astype(np.float32)

gyms = [subprocess.Popen(['node', a.gym, str(state['round'] * 10 + i + 1), str(a.races), str(a.each), str(T), a.map, a.kind, str(a.crowd)], stdin=subprocess.PIPE, stdout=subprocess.PIPE) for i in range(a.gyms)]
def take(g, *shape): 
    size = int(np.prod(shape)) * 4
    b = g.stdout.read(size)
    if len(b) < size: raise SystemExit('a gym has stopped')
    return np.frombuffer(b, np.float32).reshape(shape)

pace = a.rate; tally = {}
began = last = time.time(); log = open(f'{a.keep}/log.jsonl', 'a')
dump(f'{a.keep}/history-{state["round"]:05d}.json')
for _ in range(a.rounds):
    msg = json.dumps(brain()).encode()
    for g in gyms: g.stdin.write(struct.pack('<I', len(msg)) + msg); g.stdin.flush()
    got = [[take(g, N, T + 1, SEES), take(g, N, T, DOES), take(g, N, T), take(g, N, T), take(g, N, T), take(g, len(NAMES), 3)] for g in gyms]
    mid = time.time()
    see, act, odd, pay, end = [np.concatenate([g[k] for g in got]) for k in range(5)]
    each = sum(g[5] for g in got); sums = each[:MAPS].sum(0)
    x = norm(see)
    v = np.asarray(value(state['params']['v'], x))
    pay = pay + a.gamma * v[:, :-1] * (end == 2)
    adv = np.zeros_like(pay); run_ = np.zeros(len(pay))
    for t in range(T - 1, -1, -1):
        on = (end[:, t] == 0) * 1.0
        run_ = pay[:, t] + a.gamma * v[:, t + 1] * on - v[:, t] + a.gamma * LAM * on * run_
        adv[:, t] = run_
    ret = adv + v[:, :-1]
    flat = lambda q: jnp.asarray(q.reshape(-1, *q.shape[2:]))
    data = [flat(x[:, :-1]), flat(act), flat(odd), flat(adv), flat(ret)]
    n = adv.size; part = min(1.0, state['made'] / a.steps)
    for _e in range(EPOCHS):
        order = rng.permutation(n)[: n // BATCH * BATCH].reshape(-1, BATCH)
        p_, m_, u_, kl = epoch(state['params'], state['m'], state['u'], state['t'], data, order, pace, 0.003 * (1 - part), float(_ >= warm))
        state.update(params=p_, m=m_, u=u_, t=state['t'] + len(order))
        if kl > 0.03: break
    # Bigger steps while they change little, and smaller ones when they change a lot.
    pace = float(np.clip(pace * (0.8 if kl > 0.016 else 1.1 if kl < 0.008 else 1), 3e-5, a.rate))
    # What it sees is measured anew after the round, so that a round uses one measure throughout.
    s = see[:, :-1].reshape(-1, SEES).astype(np.float64); c, k = state['count'], len(s)
    # Whoever drives alone sees nobody. That must not change how it measures what others do.
    same = s.var(0) < 1e-9
    d = s.mean(0) - state['mean']; tot = c + k
    state['var'] = np.where(same, state['var'], (state['var'] * c + s.var(0) * k + d * d * c * k / tot) / tot)
    state['mean'] = np.where(same, state['mean'], state['mean'] + d * k / tot); state['count'] = min(tot, 5e6)
    state['made'] += n; state['round'] += 1
    now = time.time(); state['hours'] += (now - last) / 3600
    row = {'round': state['round'], 'made': state['made'], 'hours': round(state['hours'], 4), 'pace': round(float(sums[0] / sums[1]), 2), 'falls_per_km': round(float(sums[2] / max(1, sums[0]) * 1000), 2),
           'each': {n: [round(float(q[0] / max(1, q[1])), 1), round(float(q[2] / max(1, q[0]) * 1000), 2)] for n, q in zip(NAMES, each) if q[1] > 0}, 'driven_h': round(float(sums[1] / 3600), 3), 'kl': round(float(kl), 4), 'rate': round(pace, 6), 'spread': np.exp(np.asarray(state['params']['spread'])).round(2).tolist(), 'fits': round(float(1 - np.var(ret - v[:, :-1]) / np.var(ret)), 2), 'sim_s': round(mid - last, 2), 'learn_s': round(now - mid, 2)}
    if a.game != 'race' and 'hand' in KINDS:
        # An arena: points, seconds and falls into the lava, of those who practise and of the others.
        keep_ = {k: 0.95 * tally.get(k, 0) + q for k, q in zip(NAMES, each.astype(float))}; tally.update(keep_)
        per = lambda k, i: float(tally[k][i] / max(1, tally[k][1]) * 60)
        for k in ('pace', 'falls_per_km', 'each'): row.pop(k)
        row.update(score=round(100 * per('trained', 0) / max(0.1, per('hand', 0)), 1), points=[round(per('trained', 0), 1), round(per('hand', 0), 1)], lava=[round(per('trained', 2), 2), round(per('hand', 2), 2)], maps={k: round(per(k, 0), 1) for k in NAMES[:MAPS]})
    last = now
    log.write(json.dumps(row) + '\n'); log.flush(); show(row)
    if state['round'] % 10 == 0: print(json.dumps(row).replace('"', ''), flush=True)
    r = state['round']
    if r in (5, 10, 20, 30, 40, 60, 80, 100, 130, 160, 200, 250) or r % 100 == 0: dump(f'{a.keep}/history-{r:05d}.json')
    if r % 40 == 0:
        save()
        # One round drives better than the next, so all of them stay here, and `pick.mjs` finds the best.
        os.makedirs(f'{a.keep}/brains', exist_ok=True); dump(f'{a.keep}/brains/{r}.json')
    if now - began > a.minutes * 60: break
save()
for g in gyms: g.stdin.close()
