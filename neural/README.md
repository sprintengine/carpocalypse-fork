# Bots that learned by themselves

Small neural networks that learned to race by trial and error. In a race against bots on Carnage, in Last One Rolling and in Convoy, they drive all nineteen: one net for each vehicle on each of
nine race maps, in `src/learned/brains/`. Those whose names end in `-real` drive the realistic cars of a race. The others drive the cars of before, in the games that still have them. The four characters of a vehicle share its net, and it is told who is at the wheel: how much temper they have, how sly
they are, and what is fitted to their vehicle. Online the server drives them in the same way. Easy games and the other modes keep the bots of `src/sim/bots.ts`.

What the game needs is in `src/learned/`:

- `driver.ts`: what the driver sees, the net itself, and how it moves the controls. It decides 15 times a second.
- `pilots.ts`: lets nets drive the bots of a race. `teach.ts` loads them, and gives everybody the add-ons that suit them best.
- `unpack.ts`: reads the small files that `pack.ts` here writes.

What teaches them is here:

- `gym.ts`: lets many cars practise at once, without drawing anything. They drive the car that people have, with the real physics.
- `learn.py`: the learner (PPO). It starts four gyms, and saves its state so that it can go on after a stop. `train.sh` does that for many vehicles and maps.
- `style.ts`: what each character likes, in points.
- `match.ts`: full races of twenty, half of them with nets and half with the bots. `where.ts` counts where a net falls, and `arms.ts` what they do with their weapons.
- `seat.ts`: whole races with a learned bot in the seat of a person, one in each vehicle, to see whether people get the same chances as bots.
- `modes.ts`: races nets against the bots of the game in another game on the roads, half and half. `why.ts` says what wrecked each of them.
- `duel.ts`: races new nets against old ones, or new add-ons against old ones, half and half in the same race.
- `outfits.ts` and `pick_outfits.py`: race with add-ons by lot, and find the best set for every character.
- `levels.ts`: whole races between bots on each difficulty, to see how far apart they are. `duels.ts` does the same in the other games, where half of the bots play on one difficulty against half on another.
- `lap.ts` and `table.ts`: races alone, on one map or on all of them. `land.ts` and `page.mjs` write the data for the page with the replay.
- `try.config.ts`: builds a copy of the game that needs no server, for trying new nets.

They get a point for every ten metres along the road, and lose one when they fall off, crash or get no further. In traffic they also lose a part of what those near
them win, so that it pays to hold them up. The furious ones get points for hitting others and for wrecks, the sly ones for whoever drives into their traps, and the
calm ones lose more when they are hit or fall. Everybody gets points for wrecking whoever has a price on their head. Nobody tells them how to drive.

## After a change to the car, the add-ons, the moves or a map

Every net has to practise again. Fifteen minutes for each are enough when it starts from the last one, and several computers can share the work.

```sh
python3 -m venv ~/venv && ~/venv/bin/pip install jax numpy
node neural/build.mjs gym outfits match pack
# <folder>/<from>/state.npz is what it starts from, or the net in src/learned/brains if <from> is `game`. Run this until it says that all is done.
neural/train.sh <folder> ~/venv/bin/python 15 canyon:<from>:truck canyon:<from>:bike
node node_modules/.neural/match.mjs <folder>/training2-canyon-bike/brain.json 8 canyon
node node_modules/.neural/pack.mjs <folder>/training2-canyon-bike/brain.json src/learned/brains/canyon-bike-real.bin
```

Everything can be watched while it happens. With `--live <folder>`, or `NEURAL_LIVE=<folder>` for all that `train.sh` starts, `learn.py` also adds each round to
`<folder>/<game>-<map>-<vehicle>.jsonl`, and the page "Bots in training" draws those files. `--game` says which game the practice is for. Where speed is not what counts,
put a number called `score` in the row, higher for better, and the page draws that too.

A new map or vehicle has no net to start from. Without a `state.npz`, `learn.py` begins with one that knows nothing, and learns all the maps in a few hours.
The two maps of Killard Point began with a net of Storm Coast. One net for all vehicles practised on both of them for two hours, `learn.py --map killardloop,killard --crowd 1`, and then every
vehicle went on from that one by itself, for seven to fifteen minutes on each map. That was much quicker than five nets that start on their own.
When something else is to be seen, `look` puts it last, so that the old nets still work.

## Other games

Hardcore has nets of its own, `<map>-<vehicle>-real-hardcore.bin`. They went on from those of the race for six minutes each with `GAME=hardcore neural/train.sh`, where an accident costs eight points. Their falls in the practice hardly change, so only whole games show what they gain: `AGAINST=<brains>` lets `modes.ts` play them against the nets of the race. On Cauldron and Runaway the nets of the race finish ahead of them, and on Night Carnival none were trained, so the nets of the race drive on those three.

Everybody drives the realistic cars of `src/sim/real.ts` in every game. `OLD=1` gives them the cars of before. The nets then also feel the ground under each tyre (`feel` in `driver.ts`), and four of ten practise with a handicap, a weaker engine and less grip.
That is what makes Hard easier than Carnage, and because the nets know every handicap, `HANDICAP` in `race.ts` can change without any practice. `course.sh` lets one vehicle learn a map alone first, and then with others.

The ghosts of the rally come from nets that practise alone, `GAME=rally`, where nothing counts but speed. `rally.sh` runs that for one vehicle on one map, and `FIT` says what is fitted to it. `ghosts.ts` then lets every character that drives this vehicle
race with it, with many seeds, and writes the fastest race without an accident into `src/ghosts/`, if it beats the one that is there. These nets only serve for that, so they are not in the game. After a change to the car or a map the ghosts have to be recorded again, because they would
drive through what is new. Take the time out of `laps.json` before that.

```sh
node neural/build.mjs gym ghosts
FIT='{"tyres":"soft"}' neural/rally.sh <folder> ~/venv/bin/python 15 jungle bike <state.npz>
FIT='{"tyres":"soft"}' node node_modules/.neural/ghosts.mjs jungle <folder>/rally-jungle-bike/brain.json 20 "" src/ghosts
```

`CAR=valkyrie`, or another car of `src/sim/rallycars.ts`, puts everybody into that rally car. They all drive it alike then and wear no add-ons, so one character is enough. A net for one practises with `CAR` in front of `rally.sh` too, as a `buggy`, and starts from the net of a buggy. With `bots` for the net the plain bots drive, which is good enough for the stages. `TRIES=60` looks for faster ways through a map with turn-offs:

```
CAR=valkyrie TRIES=60 node node_modules/.neural/ghosts.mjs canyon bots 4 4 src/ghosts
```

In a Tanker Heist a net does not drive alone. It corrects what the bot of the game wants to do, so at first it drives like that one (`src/learned/heist.ts`). `heists.ts` is the practice for it, `train_heist.sh` runs it, and `heist.ts` plays a net against the bots of the game. One net drives all vehicles.

In Infected, King of the Hill and Capture the Flag such nets never got better than the bots of the game, even after hours. There the bots learned better habits instead: every number that says how they play has a factor in `src/sim/habits.ts`. `habits.ts` plays matches in which every bot or team has its own mix of them, `habits.py` works out what wins, and `habits.sh` runs both, round after round. With no width, `habits.mjs` plays the habits against the bots without any, or against those of the file in `AGAINST`. After a change to the cars they have to be learned again.

In Infected the two sides learn apart from each other, and each vehicle has habits of its own on both, which are in `SIDES`. `chases.ts` plays matches in which one side learns and the other stays as it is, and `chases.py` works out the habits. Whoever is infected gets better only by catching more of those they could have caught, and everybody else only by staying healthy longer. The healthy always play as in carnage there, or the infected would learn to catch only beginners. `chases.sh` runs the matches on any number of computers, while one of them runs `chases.py` and says in the file `side` whose turn it is.
