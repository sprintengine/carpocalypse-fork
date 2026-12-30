# Bots that learned by themselves

A small neural network that learned to race by trial and error. It drives all five vehicles on all seven race maps, among others who bump and shoot. It is an
experiment, and nothing in the live game uses it.

- `driver.ts`: what the driver sees, the net itself, and how it moves the controls. It decides 15 times a second.
- `gym.ts`: lets many cars practise at once, without drawing anything. They drive the car that people have, with the real physics.
- `learn.py`: the learner (PPO). It starts four gyms, and saves its state so that it can go on after a stop.
- `pilots.ts`: lets the net drive some of the bots of a real race.
- `match.ts`: full races of twenty, half of them with the net and half with the bots. `where.ts` counts where the net falls.
- `lap.ts` and `table.ts`: races alone, on one map or on all of them.
- `pack.ts` and `unpack.ts`: a small file of what was learned, for the browser.
- `try.ts` and `try.config.ts`: build a copy of the game for racing against the learned bots. It needs `brains/all.bin`, and `brains/<map>.bin` for each map that has its own net.
- `land.ts` and `page.mjs`: write the data for the page with the replay.

It gets a point for every ten metres along the road, and loses one when it falls off, crashes or gets no further. In traffic it also loses a part of what those
near it win, so that it pays to hold them up. Nobody tells it how to drive.

First one driver learns all the maps. Each map then gets a copy of it, which practises only there. One round drives better than the next, so `learn.py` keeps
one in forty in `brains/`, and `match.mjs` tells which of them is best.

```sh
python3 -m venv ~/venv && ~/venv/bin/pip install jax numpy
node neural/build.mjs gym match pack
~/venv/bin/python neural/learn.py --gym node_modules/.neural/gym.mjs --keep <all> --crowd 1 --minutes 60
cp <all>/state.npz <jungle>/
~/venv/bin/python neural/learn.py --gym node_modules/.neural/gym.mjs --keep <jungle> --map jungle --crowd 2 --each 16 --races 3 --minutes 20
node node_modules/.neural/match.mjs <jungle>/brain.json 8 jungle
node node_modules/.neural/pack.mjs <jungle>/brain.json neural/brains/jungle.bin
npx vite build -c neural/try.config.ts
```
