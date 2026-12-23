# Carpocalypse

A bright, chaotic off-road race that runs in the browser. Twenty racers in jeeps, dirt bikes, buggies and trucks fight it
out over a canyon circuit with big jumps, a river, mud, a forest and a cliff road. The road splits in two places.

You race against bots for now. Racing with friends comes next, followed by damage and bombs.

Blue strips on the road give a short burst of speed. Two of them lead to a jump.

## Play

```bash
npm install
npm run dev      # then open the address that it prints
```

| | Keyboard | Gamepad | Phone |
| --- | --- | --- | --- |
| Go and brake | Up and Down, or W and S | Triggers | Pedals on the left |
| Steer | Left and Right, or A and D | Left stick | Press anywhere else and swipe left or right |
| Handbrake | Space | A | |
| Back to the road | R | Y | ↺ |

## How it is built

- `src/sim/` holds the track, the physics, the bots and the race rules. It has no browser code, so a server can run it too.
- `src/render/` draws all of that with Three.js. Every model, texture and sound is made in code, so there are no asset files.
- The ground is drawn from the same heights that the physics uses, and rocks collide with the same shape that you see.

`npm test` checks that no vehicle can drive through a tree, a boulder, a sign or another vehicle, and that twenty bots can
finish a race. `npm run build` makes the version to publish, in `dist/`.
