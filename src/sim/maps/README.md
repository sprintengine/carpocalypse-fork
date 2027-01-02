# How to make a map

A map is one file here, and one line in `index.ts`. `tests/maps/forge.ts` is the shortest example that uses every part, and
`map.ts` explains every field. Lengths are in metres, and `d` is always a distance along a way.

Give a race map `skulls`, from 1 to 3, for how hard it is. A race with two skulls pays 1.5 times the points, and one with three
pays twice as much.

A map that goes one way can have a `cliff`: so many metres behind the finish line the road ends at the edge of a cliff, which falls the way the road leads there. Nothing may
stand in the 300 metres after that, and no other road may lie there.

## Roads

- `net.ways` are one-way stretches of road between named places. Several ways may leave from one place and go to different
  ones, so a shortcut can skip as many places as it likes. Two ways may also share both of their ends.
- `net.places` says how far along the race each place is. Where the ways between two places differ in length, use something in
  the middle. The first way starts at 0.
- `loop: true` makes it a lap, and `finish` is then the length of the lap. Every way round has to go through the place at 0,
  and a lap needs at least two ways after each other.
- The start line needs 42 metres of road behind it, on the first way.
- A race map has two roads from the start, and half of the racers begin on each. The second one is a way with `start: 'left'` or
  `'right'`, the side of the first way on which it lies. It comes from a place of its own at 0, to which no way leads, and it is the last way
  in the list. Let it meet the first one 200 to 500 metres after the start line. `startRoad` in `startroad.ts` draws one beside another road.
  Both should take about equally long, so give the quicker one a few more bends or the slower one a boost strip. `tests/starts.test.ts` checks the rest.
- `curve` makes a smooth road out of a few points, and `stretch` cuts a part out of one. Both are in `../track`.
- Two ways may also touch, side by side on the same level, so that people can bump each other and swap. Their middles then lie
  as far apart as their half widths together. Let them touch about as far along the one as along the other, so that nobody
  gains a place by swapping. Between them the lava needs about 10 metres more than both `bank`s to be seen.
- Ways that meet have to have the same height and direction there.

## What a way can have

| | Field | Notes |
| --- | --- | --- |
| Bridge | `deck`, `decks`, `rails` | `rails` may also name the one side that has a rail. Needed wherever a road crosses 5 metres or more above another one. End it only where the two roads and their banks are clear of each other. |
| Rail on a part of a bridge | `guards` | On one side or on both. It rises slowly, so that nobody drives into its end. |
| Tilted bend | `rolls` | So many degrees at some places of a bridge. A slow one slides inwards when it tilts too much. |
| Crossing on the level | nothing | Give both roads the same height there. |
| Jump over a gap | `gap`, `gaps` | It may lie on a bridge. The landing may be lower than the lip. With `climb`, the last metres of the ground in it rise to the landing, so that whoever falls short can drive out. With `slope`, all of the ground in it falls evenly from just below the lip to a lower landing. |
| Small jump | `kickers` | |
| Ledge | `ledge`, `ledges` | On one side or on both. |
| Narrow road | `widths` | |
| Ground | `ground`, `patches` | The kinds are in `grounds` of the map: grip, top speed, bumps, colour. They fade into each other. |
| Boost strip | `strips` | With `heavy`, only heavy cars and bikes feel it: everybody outside the test yard. Light ones would fly too far. With `top: DOUBLE.top` it is an orange double strip, for a jump that heavy cars only just make. Light cars get a normal push from it. |
| Worn track | `worn` | The road lies on the land as it is, also across a slope. The land gives way to every other road. |
| Trees in the road | `posts` | Bots pass them on either side. The map puts the trees there itself, in `scatter`. |
| Lava right beside the road | `bank` | A small number gives a steep edge. |

## Lava

`lava(x, z)` says how high the lava is, so it can have any shape and can also run downhill. It is seen wherever `land` is lower.
Whoever touches it is back on their own road 2.4 seconds later, and behind the gap if they were close to one.

## Waves and blowholes

`shore` gives a road map a sea that does something. Each of its `beaches` is a straight strip with the sea on its right,
over which waves wash. The road may bend to and fro in it. It names the fork before it and the road there that stays dry. Its `holes` throw up whoever stands on
them. `../surf.ts` has the times and how hard the water pushes. All of it follows from the time of the race alone, so
nothing is sent over the network. Whoever falls into the sea of such a map is back on the road at once.
`stormcoast.ts` has all of this.

## The rides of a fair

`fair` gives a road map a `mouth` that bites on one of its roads, a `floor` in the main road that turns, `bumpers`, and stretches of the main
roads where popcorn lies deep. The main roads are those whose names begin with `main`. `../fair.ts` has the times and how much each of them does. As with the waves, nothing is sent over the network.
The bumpers are also `posts` of their way, so that bots pass them, and `scatter` puts something solid there.
`carnival.ts` has all of this, `carnivaltents.ts` lists what stands on its lawns, and `carnivalroute.ts` how high the coaster is.

## Cranes

An arena can have `cranes`, which move containers about. Each of the `loads` belongs to a crane and has one slot for every step, and after the last step the first one follows. Where a container stays, its slot is the same twice in a row.
A crane can only carry one container in a step. The `contest` picks the ways that are open at any time by itself, and a starting spot is never in a slot. Every place has to be open to everybody in all steps, and `tests/harbour.test.ts` checks that.
Who may stand on things is part of it: on an arena with cranes, whoever is more than 2.4 metres above the ground for a while is put back.

## A train

`rail` gives a road map a railway: where its main road crosses the rails, and the stretches where coal lies deep. The rails themselves, and the train on them, are in `runawayroute.ts` and `../railway.ts`.
A crossing has to be level. With a leap over the train between the same two places, nobody has to wait. `runaway.ts` has all of this.

## Roofs

`roofs` are circles close together along everything above a road that is only drawn, such as a tunnel. Nothing falls down on the road there. A roof that is one of the `solids` needs none.

## Solid things of its own

`solids` are pieces that belong to one place, such as the walls and the roof of a tunnel. `shapes` describes a kind of thing
that stands in many places, and a kind that is `hulls` may have several pieces. Each piece is a list of corners, and the shape
around them is solid. Draw them from the same numbers, so that everything is solid where it looks solid. The camera comes
nearer when one of the `solids` is in its way. `jungle.ts` has all of this.

## Real places

`killard.ts` is Killard Point in County Down. `killard/land.json` has the real heights and what lies where, and `killard/things.json` the houses, the
roads and the hedges. `killard/survey.ts` says where all of it comes from. The line of the road was drawn by hand on a map, and `road` turns its points into ways, with
jumps, holes and boosts given by their place on that map. `drowns` gives back whoever falls into the sea. A `ford` is a stretch under 0.75 metres of water.
`killardloop.ts` is laps round the nature reserve, on the same land. Both maps get their ways from `killard/draw.ts`, and the heights that a map gives its
roads shape the land and the cliffs round them. `hole` is for a finish that flies into a hole in the map's own land.
The cows are in `src/render/cows.ts`. They are only drawn, so they stop nobody.

## Roads that do no harm

A car is hurt when its speed changes suddenly, so what counts is how suddenly the ground turns upwards. The top of a hill does
no harm, but its foot can. The kick grows with the square of the speed.

- Let the slope change by at most 0.03 to 0.05 for each metre where people drive 40 m/s and more, and by at most 0.08 at 25 m/s. A slope from
  level to 1 in 4 then needs about 6 metres of rounding, and more on a fast road. `tests/smooth.test.ts` fails above 0.11.
- A landing should fall away in the direction of the flight. A level one after a deep drop breaks wheels.
- Think of whoever is slow as well. At 20 m/s people fall short of most jumps, and a level pit with a wall behind it wrecks them. Give a gap with a low
  landing a `slope`, or a `climb` out of it. Lava and deep water are fine, because they put people back.
- Two roads that overlap need the same height, also where a shortcut has only just left. Let it rise or fall only when it is clear of the
  other one, and begin and end a bridge only there. The deck digs a trench into whatever lies under it.
- Bumps that repeat need length: 0.7 metres high every 17 metres is a lot of fun, and 0.85 every 15 breaks wheels at full speed.
- A ramp on open ground needs even land from 15 metres before it to 40 metres behind its lip, without a road that crosses it, a hill, another ramp, a rock or a tree.
  `clear` in `field.ts` tells which trees would stand in its way.
- Do not end a fast road at a right angle to another one, with a wall across from it.

## How far vehicles jump

The distance from the lip in metres, flat out, measured in the game. The three numbers are for a landing that is level, 10
metres lower and 20 metres lower. The strip lies 16 metres before the ramp.

| Ramp and rise | Strip | Truck | Buggy |
| --- | --- | --- | --- |
| 18 and 2.6 | none | 44, 63, 76 | 49, 70, 84 |
| 18 and 2.6 | `top: 1.35` | 76, 98, 115 | 85, 109, 126 |
| 24 and 4 | none | 48, 65, 77 | 54, 72, 85 |
| 24 and 4 | `top: 1.35` | 82, 104, 119 | 92, 114, 131 |

Without a strip a bike flies about 10 metres further than a truck. With one it flies 8 metres less, because a strip gives it
less speed. Leave a quarter of the distance spare, because few people arrive flat out.

## Falling onto a road below

With `catches` in the `net`, whoever falls off a bridge lands first, and drives on if a road is no further away than that many metres. Otherwise they are put back on the bridge. `carnival.ts` has this.

## Before it is done

`mistakes` in `tests/maps/check.ts` finds roads that do not meet, bridges that are missing or too low, and lava on the road.
The tests run it on every map that has both ways and lava. A map with `grounds` is drawn in a plain look until it gets its own.

The cards on which people pick and vote show `src/assets/maps/<id>.webp`, 512 by 288 pixels, taken in the game from behind and above some vehicles.
The name goes over the lower left corner. Without the file the card is plain. A new game and a new map also need their words in `src/text.ts`.
