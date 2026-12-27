# Plan: five new modes, new maps, and simulations that check the balance

This file is the brief for whoever builds it. This branch, `agent/new-modes`, is the feature branch for all of the work.
Delete this file in the last commit before the branch goes into `main`.

**Two agents share this work.** You build the modes, which are stages 1 to 5. Somebody else designs and builds the new maps
together with the owner, and brings them into this branch as pull requests. So do not make any map, and leave the map files in
`src/sim/maps` and the looks in `src/render/looks` alone, apart from the small changes to `map.ts` and `index.ts` that a mode needs.

## What the owner asked for

- **Hardcore**: a race in which whoever dies is out.
- **Last One Rolling**: whoever is last is blown up every few seconds, until one is left. It has to show you when you are last.
- **King of the Hill**.
- **Convoy**, a team race: a team has one of each vehicle, and has to work together to get to the bottom.
- **Tanker Heist**: somebody drives our own tanker to an evacuation zone. It has a certain amount of health, and everybody
  else rams it and tries to blow it up. It needs a good map of its own.
- **New maps**: Scrapyard City, Storm Coast, Night Carnival and Runaway Train.
- **Simulations** for every mode, so that the balance can be checked.

The numbers below are first guesses unless they say "measured". The simulations settle them. Where this plan and the code
disagree, the code is right.

## The order

| Stage | What | Why there |
| --- | --- | --- |
| 1 | Groundwork: rules on roads, being out, watching, the balance runner | Everything else needs it |
| 2 | Last One Rolling and Hardcore | Both are "a race where people drop out", on maps that exist |
| 3 | King of the Hill | It runs on the arenas that exist |
| 4 | Convoy | It needs teams on a road |
| 5 | Tanker Heist, first on the road of Red Canyon | The most new parts. Its own map follows |
| Maps | Scrapyard City, Storm Coast, Night Carnival, and maybe Runaway Train | Not yours. They are made beside the stages |

Each stage is worth releasing without the ones after it.

## Stage 1: groundwork

### Rules that do not need an arena

`Contest` in `src/sim/contest.ts` is the base of the arena games, and it assumes `track.map.arena`. Many places also read
`race.contest` as "this is an arena", for example `Race.reset`. So do not give a road mode a `Contest`.

- Take the questions that a game answers out of `Contest` into a small base class, `Rules`: `over`, `out`, `friends`, `held`,
  `safe`, `rough`, `laden`, `step` and `bombed`. `Contest` extends it with the vents, the nav and the help for whoever is stuck.
- `Race` gets `rules`, which is set in every mode except the plain race. `contest` stays, for arenas only.
- Go through every use of `.contest` in `src` and decide for each whether it means "a game with rules" or "an arena".
- A plain race must behave exactly as it does now. Its tests must pass unchanged.

### Modes on race maps

- Add the modes to `Mode` in `src/sim/arena.ts`: `hardcore`, `last`, `hill`, `convoy`, `heist`.
- `modesOf` in `src/sim/maps/index.ts` gives every map without an arena just `['race']`. Give `MapData` an optional list of
  what else a road is for.
- `MODES` in `src/menu.ts` holds the names. `PLAY` in `src/net/wire.ts` gives each mode its first byte. 2 is taken by the
  page's own message, so start at 5.
- Search for `mode ===` and `mode !==`. `Pickups.of` works only in a plain race today. Hardcore, Last One Rolling and Convoy
  should have pickups as well, and the layout of the news in `wire.ts` depends on that.

### Being out

`finishedAt` means "finished" in the HUD, the results, the room, the bots and the camera. Do not reuse it for somebody who
is out. Add a field of its own, `outAt`, and send it.

- Whoever is out leaves no solid wreck on the road after a few seconds, cannot be hit, and does not count for places,
  feuds, moves or disasters.
- They watch the race at once. The camera follows the leader, and a tap or a key goes to the next racer. `src/chase.ts` and
  `src/render/director.ts` already have most of it.
- Alone against bots, "race again" is there straight away. Nobody has to wait for bots.
- When no person is left in it, the match ends within 5 seconds, also in an online room. `Room` works that out from
  `finishedAt` today.
- Somebody who joins late, comes back after a lost connection, or quits has to work in every mode. Test it for each.

### The balance runner

`npm run balance -- <mode> [map] [races]` plays whole matches without a screen and prints a table. It is not part of
`npm test`, because it takes minutes. Put it in `balance/` with a vitest config of its own, because the sources import
without file endings.

- A match of 20 bots takes 5 to 7 seconds of one core (measured). Run the maps side by side.
- **Give every match another seed.** It is the third argument of `Race`. Without it every race is the same race.
- Bots drive light cars and people drive heavy ones (`HEFT` and `LIGHT` in `src/sim/weight.ts`, chosen by `vehicle.pro`).
  Run every check twice: with bots only, and with some bots that drive the heavy cars.
- Print the number of matches and the margin of error beside every share. With 32 matches a share of wins is only good to
  about 15 points either way, which is not enough to change a number for. Use 200 or more before you tune anything.
- Bots are not people. The runner finds rules that are broken. It does not prove that a mode is fun.

It prints, for each mode: how long a match takes, the share of wins for each vehicle, and the mode's own numbers below.

## Stage 2: Last One Rolling and Hardcore

### Last One Rolling

- 20 racers on the maps with laps: Red Canyon, The Cauldron and Drowned Jungle. Snow Park has no laps, so it is not one of them.
- There is no finish line. The first one goes after 30 seconds, and then one every 12 seconds. 19 have to go, so a match
  takes about 4 minutes.
- Whoever has the least `progress` among those who are left is last. Falling into lava does not put you out by itself.
- **When you are last, you must know it without reading.** The edge of the screen pulses red, a large countdown runs, the
  beeps get faster, and a bomb with a burning fuse sits on your roof, where everybody else sees it too. All of it stops the
  moment that you pass somebody.
- In the last 3 seconds two people may swap places many times. The place counts at the moment that the clock reaches zero,
  as the server sees it.
- For everybody else, a small countdown and the number who are left. The minimap marks whoever is last.
- Leaders will lap the ones who are last. Make sure that being lapped changes nothing.
- Bots: whoever is last boosts and uses everything, and the ones just ahead block.
- Check: a match takes 3.5 to 4.5 minutes, no vehicle wins less than 10% or more than 30%, and fewer than 1 in 5 of those
  who are blown up had been last for less than 2 seconds.

### Hardcore

One life for everybody does not work with the game as it is. 32 races of 20 bots, 8 on each race map (measured):

| Rule | Left after 1 min | Left at the finish | Buggies and jeeps that survive | Tankers that survive |
| --- | --- | --- | --- | --- |
| One life | 8.8 | 3.8 | 7% | 35% |
| One life, but the first 20 seconds do not count | 12.3 | 4.9 | 11% | 40% |
| **One spare life** | **15.9** | **8.9** | **28%** | **67%** |
| Two spare lives | 18.8 | 13.1 | 46% | 83% |

With one life, 7 of 20 are out within 30 seconds, and in 3 of the 32 races nobody reached the finish.

- **Start with one spare life.** The second death is the end. A death is a wreck, a rider who is thrown off, or lava.
- The spare life is a spare wheel that everybody can see on the vehicle. When it is gone, the vehicle smokes.
- It runs on every race map. The winner is the first over the line. If nobody gets there, it is whoever got furthest.
- Heavy vehicles survive far more often. Look at who wins before you change anything, because they are slower too. If tankers
  or trucks win more than 30%, give the light vehicles a second spare wheel instead of changing how anything drives.
- Bots should care a little about their lives: with none to spare, they stay further from the lava.
- The Cauldron is the hardest map. If fewer than 3 get to the finish there on average, give it one spare more.
- Check: 6 to 12 of 20 finish, and every vehicle wins between 10% and 30%.

## Stage 3: King of the Hill

- Two teams of five, on Ember, Frost and Gulch, which are the same from both sides.
- The hill is a glowing ring about 14 metres across. A team gets a point for each second in which it is in the ring and the
  other team is not. The first to 90 points wins, or whoever leads after 5 minutes.
- The hill moves every 40 seconds. The next place shows for the last 8 seconds, so that people can race there. Work it out
  from the seed and the time, as `Calamity` does with its disasters, and the server has nothing more to send.
- Every place needs a twin on the other side, or has to lie in the middle, so that neither team is nearer over a match.
- Health, wrecks and starts at the base are those of capture the flag. Take them out of `Flags` into something that both
  use, rather than copying them.
- Bots: a new small `Pilot` beside `Raiders`. Two hold the ring, two hunt whoever comes near, and one goes early to the next.
- On the screen: the two scores, an arrow to the hill, and the ring in the colour of whoever holds it.
- Check: each side wins 45% to 55%, a match takes 3 to 5 minutes, the ring is fought over for 20% to 50% of the time, and
  somebody is in every place that the hill goes to.

## Stage 4: Convoy

- Four teams of five. Each team has one jeep, bike, buggy, truck and tanker, which fills the grid of 20 exactly. The CAST in
  `src/sim/cast.ts` has four of each already.
- It starts on Snow Park, which is one way and goes downhill, and on Storm Coast once that exists.
- **A team is done when all five are at the bottom, and the first team that is done wins.** So the quick ones gain nothing by
  leaving the tanker behind.
- What makes people work together:
  - The tanker fills the boost of teammates who drive near it.
  - Whoever is wrecked comes back beside the nearest teammate ahead of them, and sooner when one is near.
  - Teammates cannot hurt each other. Everybody can ram the other teams.
- Do not add more than that before it has been played.
- Friends who join together are on one team. Two people may want the same vehicle: whoever came first keeps it, and the other
  one gets a free one and sees that before the start. Bots take the rest.
- `teamOf` gives two teams (`id % 2`). Convoy needs four, so let the rules say who is on which team.
- A person who leaves or falls asleep must not sink the team. `Room.takeWheel` already gives their vehicle to a bot.
- On the screen: your four teammates with how far they are, and the place of your team.
- Check: every team wins 20% to 30%, the first team is done in 3.5 to 5 minutes, and the last of a team is less than 40 seconds
  behind its first one. Also run it with the help switched off. If that changes nothing, the help is too weak.

## Stage 5: Tanker Heist

- One tanker against everybody else, 10 in all. It uses our own tanker, and **a person drives it** whenever there is one.
- Three rounds. The tanker goes to somebody else in each, as `Infected` hands out its first one. People come before bots.
- The tanker has to get from the gate to the evacuation zone, about 2.4 km. It does 29.7 metres a second at best, so an
  undisturbed run takes about 90 seconds. After 3 minutes the round is over, and the attackers have won it.
- The tanker's health is one bar that everybody sees. Rams take health by how hard they hit, as `rams` in `src/sim/flags.ts`
  works it out. Bombs and special moves take health too. It smokes at half, and burns at a quarter.
- Pushing slowly against it does little, or ten vehicles would just lean on it.
- If the tanker lies on its roof or leaves the road, it is put back and loses a tenth of its health.
- Attackers are wrecked as in a race. They come back after 3 seconds on a side road about 150 metres **ahead** of the tanker,
  never behind it and never in its way.
- The driver has boost and the oil that the tanker has now. Give it nothing else at first.
- Points: the driver gets some for each part of the way and a lot for arriving. An attacker gets the damage that they did, and
  a little more for the last hit. The most points after three rounds wins.
- When it blows up, it should be the biggest explosion in the game, with a slow camera for a second.
- Bots that attack must not all come from behind. Some wait at the crossings and hit it from the side.
- Teammates who guard the tanker are left out on purpose. Add them only if one against nine cannot be balanced with health.
- Rules and roads: this is a road map with `Rules`, not an arena. The bots follow the roads, and `progress` says how far it got.
- Check: the tanker arrives in 40% to 55% of the rounds, the median round takes 80 to 150 seconds, and when it does not arrive,
  it is beyond the halfway point at least half of the time. Tune the health first and nothing else.

### The road for it

- Build it on the main road of Red Canyon first, and do not wait for Scrapyard City.
- The map says where the tanker starts, where the evacuation zone is, and which checkpoints lie between them. The tanker has to
  pass all of them in their order, or the zone stays shut. Otherwise its driver would take the shortcuts of the attackers.
- Run the balance with roads of 1.8, 2.4 and 3 km and with different amounts of health, and write the results into the pull
  request. The length of Scrapyard City depends on them, so do this early in the stage.

### Its map: Scrapyard City (not yours)

- A desert city built out of scrap, in late golden sun. Palette: rust orange, sand, faded yellow and teal paint on the
  containers, black shadows, and one green that only the evacuation zone has.
- The main road is 16 to 20 metres wide, winds from a gate in one corner to the zone in the opposite one, and has no corner
  that a tanker cannot take at speed.
- Two side roads of 8 metres run beside it and cross it four or five times. One raised road on scrap bridges has ramps from
  which people jump down onto the main road.
- Three places to remember: the crusher, a narrow gate with walls of crushed cars; the cranes, whose magnets swing over the
  road; and the long last straight, with the green light at its end.
- No lava. A fall costs time and nothing else.
- Shapes: stacks of flat cars, containers, cranes, tyres and a water tower. Each is one or two simple pieces, repeated.
- It is for the heist only at first.

## The race maps (not yours)

`src/sim/maps/README.md` says how to make a map, and `mistakes` in `tests/maps/check.ts` finds broken roads. Every map is
drawn by code, without files for models or textures. Each of these has 2 or 3 `skulls`.

- **Storm Coast.** One way, downhill along cliffs, at dusk. Dark teal sea, wet black road, white foam, a warm light from the
  lighthouse. Waves wash over a low causeway from time to time, with a warning, and a higher and longer road stays dry.
  Wrecked ships are ramps and tunnels. The round of the lava on the arenas (`TIDE`) is the example, but it works only on
  arenas today. Good for Convoy as well.
- **Night Carnival.** Laps, at night, in an old amusement park. Pink, cyan and yellow bulbs on near-black blue. A road on the
  roller coaster, a clown's mouth as a tunnel, and a Ferris wheel in the middle that shows people where they are. Real lights
  are slow on phones, so the bulbs glow by themselves and light nothing.
- **Runaway Train.** Laps in a red canyon at noon. A long freight train crosses the road twice in each lap, and ramps lead over
  it. Where it is depends only on the time of the race, so nothing has to be sent. It is a moving wall. **Nobody drives on its
  roof**, because landing on something that moves would go wrong over the network.

Check each map with the balance runner: a race takes 3.5 to 5 minutes, no road is taken by fewer than 1 in 10, no vehicle wins
more than 30%, and there is no place where more than 1 in 5 of all wrecks happen.

Measured for comparison, with bots, from the first to the last over the line: Red Canyon 237 to 302 seconds, Snow Park 209
to 249, The Cauldron 241 to 296, Drowned Jungle 197 to 246.

## How to work

- Every stage is a branch from `agent/new-modes` and a pull request back into it, never into `main`. A stage may be two pull
  requests when it is large. Commit in pieces that make sense by themselves, and merge with a merge commit.
- There is no CI. Before each merge run `npx tsc --noEmit`, `npm test` and `npm run build`, and say in the pull request
  what you ran.
- One fresh Claude Opus agent that did not write the code reviews each pull request. It reports only what a player will really
  hit, with the path through the code that shows it. Fix those. Leave style, "could happen" cases and old problems alone, and
  list in the pull request what was left and why. Two rounds at most.
- When all stages that the owner wants are in, review the whole branch once more, above all where the pieces meet. Then open
  the pull request into `main`, and leave the merge and the release to the owner. Releasing needs a login that you do not have.
- Bring the branch up to date with `main` before every stage.
- The repository is public. Never write personal details, machine names, addresses or home folders into code, commits or pull
  requests, and do not name other games. Do not commit screenshots, mock-ups or concept art. The owner gives you the concept
  pictures in the chat. They show mood and shapes only. Their roads are far too short, so never take a size from them.
- Keep the screen simple: no small labels and no text that explains what the picture already shows. Everything has to work with
  thumbs on a phone. You cannot test on a phone, so list what the owner should try on theirs.
- Keep to the style of the code: small files, and comments in plain, complete sentences that say why.
- Update `README.md` when a mode or a map is added.

## Left for the owner to decide

Build the default. The owner may change it later.

| Question | Default |
| --- | --- |
| Lives in Hardcore | One spare |
| King of the Hill in teams or everybody for themselves | Two teams |
| Do teammates guard the tanker | No, it is one against nine |
| Do people who are out come back as ghosts who drop bombs | No, they watch |
| Build Runaway Train | Last, if there is time |
