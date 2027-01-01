# The music

Made with Suno by the owner of the game.

| Track | Style | Speed | Plays |
| --- | --- | --- | --- |
| dune-drifter | Slow desert rock, twangy baritone guitar, deep drums | 94 BPM | Garage and room |
| sinister-slide | Death metal | About 160 BPM | Landing page and results |
| dusty-recklessness | | 150 BPM | Races on Red Canyon and Drowned Jungle, and Titan Dunes |
| pressurized-frame | | 132 BPM | Races on Red Canyon and Drowned Jungle |
| chugging-syncopated-riffs | Heavy metal | 120 BPM | Races on Red Canyon, The Cauldron and Drowned Jungle, and Titan Dunes |
| glitch-avalanche | | 135 BPM | Races on Snow Park |
| glitch-avalanche-2 | | 135 BPM | Races on Snow Park |
| frantic-descent | | Speeds up from about 98 to 105 BPM, or twice that | Races on Snow Park |
| frantic-descent-two | | Speeds up from about 140 to 154 BPM | Races on Snow Park |
| digital-necrosis | Death metal | Speeds up from about 144 to 155 BPM | Races on The Cauldron |
| neon-dystopia | Retro cyberpunk darksynth | 130 BPM | Races on every map |
| neon-inferno | Retro cyberpunk darksynth | 140 BPM | Races on every map |

## Adding a track

1. Find two moments that are a whole number of bars apart and sound alike. The music goes round between them.
2. Cut the end of the file so that it carries on with what follows the first moment, for 0.2 seconds past the second one. That
   covers the silence that the format adds. Blend the two over a few hundredths of a second, just before a drum hit.
3. Bring it to -16 LUFS, save it here as a 128 kbit/s MP3, and add both times to `TRACKS` in `src/music.ts`.
4. Name it in `SCREENS` there, or under a map in `RACES`. A map may have several, and they take turns, both from race to race and within a long race.
