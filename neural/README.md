# A driver that learned by itself

A small neural network that learns to drive one car on one map by trial and error. It is an experiment, and nothing in the game uses it.

- `driver.ts`: what the driver sees, the net itself, and how it moves the controls. It decides 15 times a second.
- `gym.ts`: lets many cars practise at once, without drawing anything. They drive the car that people have, with the real physics.
- `learn.py`: the learner (PPO). It starts four gyms, and saves its state so that it can go on after a stop.
- `lap.ts`: drives whole races of three laps, alone in the race as the game has it, with the net or with a bot.
- `land.ts` and `page.mjs`: write the data for the page with the replay.

It gets a point for every ten metres along the road, and loses one when it falls off, crashes or gets no further. Nobody tells it how to drive.

```sh
python3 -m venv ~/venv && ~/venv/bin/pip install jax numpy
node neural/build.mjs gym lap land
~/venv/bin/python neural/learn.py --gym node_modules/.neural/gym.mjs --keep <folder>
node node_modules/.neural/lap.mjs <folder>/brain.json 3
node node_modules/.neural/lap.mjs bot 3
```
