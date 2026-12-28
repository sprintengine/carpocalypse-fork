/**
 * Every word that a player can read, and nothing else. To change what the game says, change it here.
 * A line with a gap in it is a function, and says what fills the gap. `index.html` takes its words from here as well, as {{page.play}}.
 * Only the test yard, which players never see, keeps its own words.
 */

/** The ending of a place: 1st, 2nd, 3rd, 4th. */
const ending = (n: number): string => (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
const times = (n: number): string => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

const SWITCH = ['Off', 'On'];
const STRENGTH = ['Off', 'Light', 'Normal', 'Strong'];
const AMOUNT = STRENGTH.slice(1);
const STEPS = ['Lowest', 'Lower', 'Normal', 'Higher', 'Highest'];

export const TEXT = {
  /** Words that never change while the game runs. `index.html` names each of them. */
  page: {
    title: 'Carpocalypse',
    loading: 'Loading…',
    // The landing page
    play: 'Play local',
    meet: 'Play online',
    /** On an iPhone, which shows the whole screen only from the home screen. */
    whole: 'For full screen, tap Share, then Add to Home Screen',
    // The cards
    pick: 'Pick a game',
    games: 'Games',
    maps: 'Maps',
    bots: 'Bots',
    friends: 'Play with friends',
    // The garage
    speed: 'Speed',
    grip: 'Grip',
    weight: 'Weight',
    parts: 'Parts',
    chains: 'Tyre chains',
    chainsDo: 'More grip, lower speed',
    // The room
    shareCode: 'Share the code of your party',
    enterCode: 'Enter a code',
    openMatches: 'Open matches',
    otherGame: 'Pick another game',
    swap: 'Change vehicle',
    // In a race
    healthy: 'Still healthy',
    raceAgain: 'Race again',
    results: 'Results',
    // The buttons on a phone, for people who cannot see their pictures
    reset: 'Back to the road',
    behind: 'Look behind',
    bomb: 'Drop a bomb',
    move: 'Special move',
    // After a race
    watch: 'Watch',
    vote: 'Vote for the next game',
    somethingElse: 'Something else',
    turn: 'Turn your phone sideways',
    // The settings
    back: 'Back',
    settings: 'Settings',
    close: 'Close',
    you: 'You',
    controls: 'Controls',
    controlsHint: 'Pick one to change it',
    music: 'Music',
    sounds: 'Sounds',
    graphics: 'Graphics',
    showFps: 'Show FPS',
    autoGas: 'Automatic gas',
    on: 'On',
    off: 'Off',
    usualControls: 'Default controls',
    done: 'Done',
    quit: 'Leave the race',
    options: 'Graphics options',
    customGraphics: 'Custom graphics',
    aboutCustom: 'Pick every option yourself. Yellow ones are not as in the preset that you started from',
    startFrom: 'Start from',
    // The name and the picture
    nameAndPicture: 'Your name and picture',
    yourName: 'Your name',
    optional: 'Optional',
    yourPicture: 'Your picture',
    /** For gamepads, which spell the name with the stick. */
    letters: 'Up and down change the letter. Right adds one.',
    sound: 'Sound',
  },

  /** What each game is called, and what it is about in a few words. */
  games: {
    race: { name: 'Race', line: 'Twenty start, and the first one home wins.' },
    flags: { name: 'Capture the flag', line: 'Two teams. Bring their flag to your base.' },
    hill: { name: 'King of the Hill', line: 'Two teams, one ring. Keep them out of it.' },
    infected: { name: 'Infected', line: 'One of you has it. Do not get touched.' },
    last: { name: 'Last One Rolling', line: 'Whoever is last blows up. Again and again.' },
    hardcore: { name: 'Hardcore', line: 'One spare wheel. After that you are out.' },
    convoy: { name: 'Convoy', line: 'Four teams of five. All five have to get there.' },
    heist: { name: 'Tanker Heist', line: 'Four teams, four tankers. Get yours home first.' },
    test: { name: 'Test yard', line: '' },
  },

  /** The maps. Nothing shows `line` yet. */
  maps: {
    canyon: { name: 'Red Canyon', line: 'Leap the river, or take the long way round.' },
    carnival: { name: 'Night Carnival', line: 'Three laps of the fair. The clown bites.' },
    cauldron: { name: 'The Cauldron', line: 'Laps around the top of a volcano. Mind the middle.' },
    dunes: { name: 'Titan Dunes', line: 'Old bones, deep sand, and one of you is infected.' },
    ember: { name: 'Ember Pit', line: 'Two teams, two flags. Bring theirs home.' },
    frost: { name: 'Frostbite Lake', line: 'Thin ice, fast chutes, two flags.' },
    gulch: { name: 'Geyser Gulch', line: 'Two forts, big jumps, and geysers that throw you sky high.' },
    jungle: { name: 'Drowned Jungle', line: 'Between giant trees, up a cliff, and off it.' },
    runaway: { name: 'Runaway Train', line: 'Beat the train, leap over it, or dive below it.' },
    scrapyard: { name: 'Scrapyard City', line: 'A desert city built out of scrap.' },
    snowpark: { name: 'Snow Park', line: 'Straight down. Mind the edge.' },
    stormcoast: { name: 'Storm Coast', line: 'Down the cliffs, and mind the waves.' },
  },
  /** How hard a map is, for people who cannot see its skulls. */
  hard: { 1: 'easy', 2: 'medium', 3: 'hard' },
  mapCard: (map: string, hard: string) => `${map}, ${hard}`,

  /** The cards on which people pick a game and a map. */
  pick: {
    /** The card that leaves the game and the map to luck. */
    any: 'Surprise me',
    anyLine: 'Any game, on any map.',
    playing: (people: number) => `${people} playing`,
    /** How hard the bots play. */
    bots: { easy: 'Easy', carnage: 'Carnage' },
    next: 'Next',
    done: 'Done',
    findMatch: 'Find match',
  },

  /** `move` is the special move of a vehicle, and `does` follows it on the same line. */
  vehicles: {
    jeep: { name: 'Warhound', line: 'An armoured jeep. Does everything well, and shrugs off a bump.', move: 'Missile', does: 'chases whoever is ahead' },
    bike: { name: 'Banshee', line: 'A motorbike with teeth. The fastest of all, until something hits you.', move: 'Jets', does: 'hop over whatever is in the way' },
    buggy: { name: 'Reaper', line: 'A stripped muscle car. Quick, light and happy in the air.', move: 'Fire trail', does: 'pops the tyres of whoever follows' },
    truck: { name: 'Goliath', line: 'A truck behind a plough. Slow to start, but its chains hold on oil.', move: 'Bumper', does: 'throws cars into the air' },
    tanker: { name: 'Juggernaut', line: 'A war rig full of oil. Hard to stop, and nobody wants to be behind it.', move: 'Oil slick', does: 'everybody behind you slides' },
  },
  /** The other shape of the bike. */
  chopper: { name: 'Chopper', line: 'Long, low and loud. It goes just like the Banshee.' },

  parts: {
    bar: 'Ram bar', wedge: 'Wedge', plough: 'Plough', plates: 'Scrap plates', chains: 'Chains', saws: 'Saw blades', chopper: 'Chopper', black: 'Black chopper',
    flag: 'Torn flag', spikes: 'Spikes', claws: 'Claws', horns: 'Horns', skull: 'Skull',
  },

  garage: {
    chains: 'Tyre chains: more grip, also on oil, but a lower top speed',
    alwaysChains: 'Tyre chains: this one always has them',
    /** In a convoy a friend was quicker to pick this vehicle. */
    taken: (vehicle: string, by: string) => `${vehicle}, taken by ${by}`,
    buy: 'Buy',
    /** How much money this player has. */
    money: (money: string) => `You have ${money}`,
    /** On a part that this player owns, and on one that is on the vehicle. */
    owned: 'Yours',
    worn: 'On',
    /** Where on the vehicle a part goes: the heads of the columns. */
    places: { front: 'Front', sides: 'Sides', top: 'Top', trophy: 'Trophy', frame: 'Bike' },
    tryOn: 'Pick a part to try it on',
    /** How much money is missing for a part. */
    short: (money: string) => `${money} more`,
    race: 'Race',
    /** The same button in every game that is not a race. */
    play: 'Play',
    ready: 'Ready',
  },

  /** The room where a party meets, and what the game says about the connection. */
  room: {
    start: 'Start',
    ready: 'Ready',
    jumpIn: 'Jump in',
    racing: 'Racing',
    findMatch: 'Find match',
    leaveMatch: 'Leave match',
    // The list of open matches
    players: (n: number) => (n === 1 ? 'One player' : `${n} players`),
    more: (n: number) => `${n} more`,
    voting: 'Voting for the next game',
    /** Where a match is played. A plain race does not say its game. */
    match: (game: string | null, map: string) => `${game === null ? '' : `${game}, `}${map}`,
    /** What comes after it, once that match has begun. */
    canJoin: ', racing now',
    underWay: ', under way',
    nearlyOver: ', nearly over',
    noMatches: 'None yet. ',
    online: (people: number) => (people > 1 ? `${people} people online` : 'Nobody else is online'),
    // What stands above the vehicles
    alone: 'Send friends this code, or find a match',
    botsFill: 'Bots fill the empty places',
    serverBusy: 'The server is busy. The race starts as soon as another one ends',
    canJumpIn: 'They are racing. Jump in, or wait for the next one',
    /** For whoever is not in the race that is on. The first part is one of the three above it. */
    missed: (what: string) => `${what}. You are in the next one`,
    theyRace: 'They are racing',
    watching: (names: string[]) => (names.length > 1 ? `${names.length} are watching` : `${names[0]} is watching`),
    /** In a heist nobody drives what they have picked. */
    heistVehicles: 'In this game everybody gets a rocket Jeep, and in each round one of your team drives its tanker',
    /** In a convoy a friend already has the vehicle that this player wanted. */
    youGet: (kind: string) => `You get the ${kind}`,
    friendHas: (friend: string, wanted: string, kind: string) => `${friend} has the ${wanted}. You get the ${kind}`,
    linkCopied: 'Link copied',
    // The connection
    connecting: 'Getting your game…',
    reconnecting: 'Reconnecting…',
    newVersion: 'Getting the new version…',
    matchEnded: 'That match has ended',
    matchFull: 'That match is full',
    partyRacing: 'Somebody in your party is still racing',
    partyEnded: 'That party has ended',
    partyFull: 'That party is full',
    otherTab: 'The game is open in another tab',
    noServer: 'The game server is not answering',
  },

  /** The box for the name, which also asks for the code of a party. */
  badge: {
    name: 'Your name',
    optional: 'Optional',
    code: 'Code of the party',
    fromFriend: 'From a friend',
    badCode: 'A code has 3 to 12 letters or numbers',
  },

  /** The pictures that people can pick for themselves, for people who cannot see them. */
  faces: { wolf: 'wolf', skull: 'skull', cat: 'cat', robot: 'robot', croc: 'croc', bull: 'bull', ghost: 'ghost', shark: 'shark', pilot: 'pilot', frog: 'frog', fox: 'fox', panda: 'panda' },

  you: 'You',
  somebody: 'Somebody',
  bots: {
    ziggy: 'Ziggy', dusty: 'Dusty', rusty: 'Rusty', skids: 'Skids', bigAl: 'Big Al', tank: 'Tank', roxy: 'Roxy',
    crow: 'Crow', marge: 'Marge', biscuit: 'Biscuit', turboTina: 'Turbo Tina', bonk: 'Bonk', wobble: 'Wobble', mudge: 'Mudge',
    sprocket: 'Sprocket', pickles: 'Pickles', granny: 'Granny', clutch: 'Clutch', pepper: 'Pepper', spud: 'Spud',
  },
  /** The two teams of an arena, and the four of Convoy and Tanker Heist. */
  teams: ['Blue', 'Purple'],
  crews: ['Yellow', 'Red', 'Sky', 'Violet'],

  /** What stands over the picture in every race. */
  race: {
    ending,
    go: 'Go!',
    out: 'Out',
    youWin: 'You win',
    youLose: 'You lose',
    draw: 'Draw',
    wins: (who: string) => `${who} wins`,
    lap: (lap: number, laps: number) => `Lap ${lap}/${laps}`,
    /** Hardcore: how many spare wheels are left. */
    spares: (n: number) => (n === 1 ? '1 spare wheel' : n ? `${n} spare wheels` : 'No spare wheel'),
    watching: (who: string) => `Watching ${who}`,
    watchNext: 'Press any key for the next driver',
    watchNextTouch: 'Tap for the next driver',
    toGo: (km: string) => `${km} km`,
    speed: 'km/h',
    metres: (m: number) => `${m} m`,
    // Words that jump up for a moment, for what this player did
    praise: { air: 'Big air', slide: 'Nice slide', pass: 'Close one', ram: 'Smash', bomb: 'Boom', strike: 'Bullseye', exit: 'Clean exit', landing: 'Clean landing' },
    /** The special move of this player has hit somebody. */
    hit: { missile: 'Direct hit', flip: 'Up you go', fire: 'Hot wheels', oil: 'Slippery', hop: '' },
    /** What people call the disaster of each map. */
    disaster: { rocks: 'Rockslide', logs: 'Falling trees', snow: 'Avalanche', lava: 'Lava rain' },
    disasterReady: (disaster: string) => `${disaster} ready`,
    disasterStarts: (disaster: string) => `${disaster}!`,
    goldenBoost: 'Golden boost',
    moveReady: 'Special move ready',
    // Something bad has happened to this player, or is about to
    lastLife: 'Last life!',
    tyresBurn: 'Tyres on fire!',
    tyresPopped: 'Tyres popped!',
    fireOut: 'Fire out!',
    oil: 'Oil!',
    /** An angry bot is after this player now. */
    revenge: (bot: string) => `${bot} wants revenge!`,
    missile: 'Missile',
  },

  /** What only some maps say. */
  signs: {
    /** Night Carnival. */
    carnival: { teeth: 'Mind the teeth!', bite: 'Chomp!', bump: 'Boing!', corn: 'Popcorn!', wheel: 'The big wheel is coming loose!' },
    /** Storm Coast: before a fork, and when it is too late to leave the low road. */
    coast: { fork: 'Wave! Take the high road', road: 'Wave coming! Hold on' },
    /** Runaway Train. */
    train: { warn: 'Train!', train: 'Hit by the train!', hop: 'Over the train!', coal: 'Coal!', loose: 'The train is out of control!' },
  },

  flags: {
    yourFlag: 'your flag',
    theirFlag: (team: string) => `the ${team.toLowerCase()} flag`,
    youHave: 'You have the flag. Bring it home',
    took: (who: string, flag: string) => `${who} took ${flag}`,
    dropped: (who: string, flag: string) => `${who} dropped ${flag}`,
    sentHome: (who: string, flag: string) => `${who} sent ${flag} home`,
    /** Nobody touched it for a while, so it went home by itself. */
    isHome: (flag: string) => `${flag[0].toUpperCase()}${flag.slice(1)} is home again`,
    youScored: 'You scored',
    scored: (who: string, team: string) => `${who} scored for ${team}`,
    // The heads of the results
    scores: 'Flags scored',
    sent: 'Flags sent home',
  },
  hill: { held: 'Seconds in the ring' },
  /** The head of a column in the results of both games between two teams. */
  broken: 'Vehicles broken',

  infected: {
    youFirst: 'You are infected first. Catch them!',
    first: (who: string) => `${who} is infected first. Keep away!`,
    everybody: 'Everybody is infected',
    youSurvived: (points: number) => `You survived +${points}`,
    survived: (people: number) => `${people} survived`,
    /** Somebody infected has touched this player, or they fell into the lava or the lake. */
    caught: (by: string) => `${by} got you!`,
    /** Follows the line above while others are still healthy. */
    huntOthers: ' Now hunt the others',
    theLava: 'The lava',
    theLake: 'The lake',
    youAreLast: 'Last one standing',
    youInfected: (who: string, points: number) => `You infected ${who} +${points}`,
    oneLeft: (who: string) => `Only ${who} is left`,
    round: (n: number, of: number) => `Round ${n}/${of}`,
    infected: 'Infected',
    healthy: 'Healthy',
    // The list of who infected whom
    lava: 'Lava',
    lake: 'Lake',
    didInfect: 'infected',
    // The heads of the results
    points: 'Points',
    people: 'People infected',
    seconds: 'Seconds healthy',
    rounds: 'Rounds survived',
  },

  last: { left: (n: number) => `of ${n}` },

  convoy: { left: (metres: number) => `${metres} m left` },

  heist: {
    /** What this player has to do: in big words before the round, and in a few on the sign that stays. */
    orders: {
      drives: { order: 'You drive the tanker!\nFirst to the green light wins', sign: 'First to the green light!' },
      guards: { order: 'Protect your tanker!\nBlow up the others', sign: 'Protect yours, blow up the others' },
      hunts: { order: 'Blow up the others!', sign: 'Blow up the others' },
    },
    /** This player pushes the own tanker, or is in it while others push. */
    push: 'Push!',
    pushed: 'Your team pushes you!',
    /** A rocket that was meant for the tanker has hit a teammate. */
    youCaught: 'You caught a rocket!',
    caughtFor: (who: string) => `${who} caught a rocket for you`,
    lightsLeft: (n: number) => (n > 1 ? `${n} green lights to go` : 'The last green light!'),
    missed: 'You missed a green light. Turn round!',
    youMadeIt: 'You made it!',
    yoursMadeIt: 'Your tanker made it!',
    madeIt: (team: string) => `${team}'s tanker made it!`,
    yoursGone: 'Your tanker is gone!',
    youBlewUp: (team: string) => `You blew up ${team}'s tanker!`,
    gone: (team: string) => `${team}'s tanker is gone!`,
    youBurn: 'You are burning!',
    yoursBurns: 'Your tanker is burning!',
    youLead: 'You lead!',
    yoursLeads: 'Your tanker leads!',
    // Rockets that come for this player. The driver of a tanker can stop them.
    rocketOil: 'Rocket! Drop oil',
    rocketBoost: 'Rocket! Boost',
    rocket: 'Rocket!',
    // The table after a round: who won it, why, and what comes next
    outOfTime: 'Out of time!',
    yourTeamWinsRound: 'Your team wins the round!',
    winsRound: (team: string) => `${team} wins the round!`,
    youFirst: 'You were first at the green light',
    first: (who: string) => `${who} was first at the green light`,
    late: (furthest: string) => `Out of time. ${furthest}`,
    allGone: (furthest: string) => `All four blew up. ${furthest}`,
    yoursFurthest: 'Yours got furthest',
    furthest: (team: string) => `${team}'s got furthest`,
    lastRound: 'That was the last round',
    youNext: 'Next: you drive the tanker!',
    next: (who: string) => `Next: ${who} drives your tanker`,
    roundsWon: 'Rounds won',
    rounds: (n: number) => (n === 1 ? '1 round' : `${n} rounds`),
    chip: (team: string, won: number) => `${team} ${won}`,
    yourTeamWins: 'Your team wins the match!',
    winsMatch: (team: string) => `${team} wins the match!`,
    /** Two teams have won as many rounds, so something else decides. */
    tieFurther: (a: number, b: number, team: string) => `${a} : ${b}, but ${team} got further`,
    tiePoints: (a: number, b: number, team: string) => `${a} : ${b}, but ${team} has more points`,
  },

  results: {
    earned: (money: string) => `You earned ${money}`,
    /** What people did best. The name of one of them stands in front. */
    did: {
      air: (n: number) => `flew ${n} m`,
      slide: (n: number) => `slid ${n} m`,
      ram: (n: number) => `rammed people ${times(n)}`,
      bomb: (n: number) => `bombed people ${times(n)}`,
      move: (n: number) => `got people with a special move ${times(n)}`,
      lava: (n: number) => `fell into the lava ${times(n)}`,
      water: (n: number) => `fell into the water ${times(n)}`,
      thrown: (n: number) => `flew out of the seat ${times(n)}`,
    },
    startNow: 'Start now',
    ready: 'Ready',
    changeVehicle: 'Change vehicle',
    raceAgain: 'Race again',
    // What comes next, and when
    nextGame: 'Next game',
    nextIn: (what: string, seconds: number) => `${what} in ${seconds}`,
    isNext: (what: string) => `${what} is next`,
  },

  settings: {
    levels: {
      auto: { name: 'Auto', about: 'Picks what suits this device' },
      low: { name: 'Low', about: 'For old phones' },
      medium: { name: 'Medium', about: 'For laptops, tablets and phones' },
      high: { name: 'High', about: 'For desktop computers' },
      ultra: { name: 'Ultra', about: 'For fast graphics cards' },
      extreme: { name: 'Extreme', about: 'For the fastest graphics cards' },
      custom: { name: 'Custom', about: 'You pick every option' },
    },
    autoNow: (about: string, level: string) => `${about}: ${level.toLowerCase()}`,
    changed: (level: string, n: number) => `${level} with ${n} ${n === 1 ? 'change' : 'changes'} of your own`,
    startingFrom: (about: string, level: string) => `${about}, starting from ${level}`,
    /** Some graphics only change when the game loads again. During a race that waits. */
    loadsAgain: 'Loads again when you are done',
    changesLater: 'Some of it changes when you are back at the start screen',
    controls: {
      go: 'Go', brake: 'Brake', left: 'Left', right: 'Right', handbrake: 'Handbrake', boost: 'Boost', bomb: 'Drop a bomb', move: 'Special move', behind: 'Look behind', reset: 'Back to the road',
    },
    pressKey: 'Press a key',
    pressButton: 'Press a button',
    pressEither: 'Press a key or button',
    keys: { pageUp: 'Page up', pageDown: 'Page down', numpad: (key: string) => `Num ${key}` },
  },

  /** The page with every single thing about the picture. `choices` are in the order of `CHOICES` in `render/level.ts`. */
  graphics: {
    groups: { picture: 'Picture', edges: 'Anti-aliasing', detail: 'Detail', light: 'Light and shadow', mirrors: 'Reflections', camera: 'Camera', colour: 'Colour' },
    switch: SWITCH,
    costs: ['Costs nothing', 'Costs little', 'Costs some speed', 'Costs a lot'],
    about: (about: string, cost: string) => `${about}. ${cost}.`,
    startedFrom: (level: string) => `Every option is now as on ${level}. Change any of them`,
    showFps: { name: 'Show FPS', about: 'Shows the frames per second, and how many milliseconds the graphics card (GPU) needs for each. At 60 FPS it has 16' },
    options: {
      scale: { name: 'Resolution', choices: ['Auto', '50%', '75%', '100%', '125%', '150%', '200%'], about: 'How sharp the picture is. Above 100% it is drawn larger than the screen, which smooths everything' },
      adapt: { name: 'Lower it when slow', choices: SWITCH, about: 'Makes the picture softer when the game cannot keep up' },
      fps: { name: 'Frames per second', choices: ['No limit', '30', '60'], about: 'The most that are drawn. Fewer keep a laptop cool and quiet, and save the battery' },
      upscale: { name: 'Sharp upscaling', choices: SWITCH, about: 'Keeps edges crisp when the game draws fewer pixels than the screen has, as FSR 1 does' },
      smooth: { name: 'Anti-aliasing (MSAA)', choices: ['Off', '2×', '4×', '8×'], about: 'Takes the steps out of the edges of things, and keeps them sharp' },
      filter: { name: 'Anti-aliasing filter', choices: ['Off', 'FXAA', 'SMAA', 'TAA'], about: 'Smooths the finished picture. FXAA is soft and quick, and SMAA is sharper. TAA puts many frames together, which also calms ground that glitters, but fast things can leave a faint trail' },
      wide: { name: 'Field of view', choices: ['Narrow', 'Normal', 'Wide', 'Wider', 'Widest'], about: 'How much the camera sees to the sides. Wider feels faster' },
      textures: { name: 'Textures', choices: ['Lowest', 'Low', 'Medium', 'High', 'Ultra'], about: 'Close-up detail on ground and rock. Ultra takes longer to load' },
      sharp: { name: 'Anisotropic filtering', choices: ['Off', '2×', '4×', '8×', '16×'], about: 'Keeps the road and the ground sharp further ahead' },
      relief: { name: 'Deep ground and rock', choices: ['Off', 'Near', 'Full'], about: 'Stones, ripples and cracks stand out, and cast small shadows' },
      view: { name: 'View distance', choices: ['Near', 'Medium', 'Far', 'Farthest'], about: 'How far away plants, buildings and the fine ground still show, and how clear the air is' },
      land: { name: 'Plants and stones', choices: ['Few', 'Many', 'Most', 'Lush'], about: 'How many there are. Also dust and sparks. Lush has thick grass, and every stone casts a shadow' },
      tracks: { name: 'Tyre tracks', choices: ['Off', 'Short', 'Long'], about: 'Tyres mark sand, mud, snow and grass, and leave skid marks on tar. Short fades after 10 seconds' },
      cars: { name: 'Vehicle detail', choices: ['Low', 'Medium', 'High', 'Ultra'], about: 'How round the wheels are, and how far away bolts stay' },
      shadows: { name: 'Shadows', choices: ['Off', 'Low', 'Medium', 'High', 'Ultra', 'Extreme'], about: 'How sharp the shadows are, and how far they reach' },
      distant: { name: 'Far shadows', choices: SWITCH, about: 'Shadows out to 270 metres, and sharper ones nearby' },
      soft: { name: 'Soft shadows', choices: SWITCH, about: 'Sharp where a shadow begins, and softer further away, as in real sunlight' },
      fine: { name: 'Light quality', choices: ['Medium', 'High', 'Extreme'], about: 'How finely shade, bounced light, beams and puddles are worked out' },
      corners: { name: 'Ambient occlusion', choices: ['Off', 'Low', 'Medium', 'High'], about: 'Shade in corners and on the ground under things' },
      dark: { name: 'Occlusion strength', choices: AMOUNT, about: 'How dark that shade in corners gets' },
      around: { name: 'Occlusion reach', choices: ['Short', 'Normal', 'Long'], about: 'How far that shade spreads from a corner' },
      bounce: { name: 'Bounced light', choices: STRENGTH, about: 'Lava and sunny ground light up what is beside them' },
      beams: { name: 'Light beams', choices: ['Off', 'Simple', 'Full'], about: 'Sunlight in dusty air. Full follows every shadow, and needs shadows' },
      rays: { name: 'Beam strength', choices: AMOUNT, about: 'How bright the light beams are' },
      fire: { name: 'Light from fire', choices: STRENGTH, about: 'Explosions, flames and sparks light up the ground and the vehicles around them' },
      leaves: { name: 'Light through leaves', choices: STRENGTH, about: 'Leaves and grass glow when the sun is behind them (subsurface scattering)' },
      shine: { name: 'Reflections on vehicles', choices: ['Low', 'Medium', 'High', 'Ultra'], about: 'How closely the land in the paint matches the place' },
      paint: { name: 'Glossy paint', choices: SWITCH, about: 'A coat of clear lacquer' },
      river: { name: 'Reflections in rivers', choices: SWITCH, about: 'Rivers mirror the land and the vehicles' },
      puddles: { name: 'Reflections in puddles', choices: SWITCH, about: 'Wet ground mirrors what stands around it' },
      glow: { name: 'Bloom', choices: STRENGTH, about: 'Light spills over from lava, flames and the sun' },
      flare: { name: 'Lens flare', choices: STRENGTH, about: 'Spots of light when you look towards the sun' },
      streaks: { name: 'Motion blur', choices: STRENGTH, about: 'The land streaks past at speed. Turn it off if it makes you feel sick' },
      heat: { name: 'Hot air', choices: STRENGTH, about: 'The view shimmers over lava and hot sand' },
      blur: { name: 'Depth of field', choices: ['Off', 'Garage', 'Light', 'Strong'], about: 'In the garage only the vehicle is in focus. Light and Strong also blur what is far away in a race' },
      fringe: { name: 'Chromatic aberration', choices: STRENGTH, about: 'Coloured edges near the sides of the picture, as from a cheap lens. Turn it off for a sharper picture' },
      vignette: { name: 'Vignette', choices: STRENGTH, about: 'Darker corners, which draw the eye to the middle' },
      sharpen: { name: 'Sharpen', choices: STRENGTH, about: 'Brings out fine detail' },
      grain: { name: 'Film grain', choices: STRENGTH, about: 'Fine noise, as on film' },
      curve: { name: 'Tone mapping', choices: ['Neutral', 'ACES', 'AgX', 'Reinhard'], about: 'How very bright light fits on the screen. ACES has the contrast of film, AgX fades softly to white, and Reinhard is flat and gentle' },
      bright: { name: 'Brightness', choices: STEPS, about: 'How bright the whole picture is' },
      contrast: { name: 'Contrast', choices: STEPS, about: 'How far apart light and dark are' },
      colours: { name: 'Colour strength', choices: STEPS, about: 'How strong the colours are' },
      mood: { name: 'Colour style', choices: ['Natural', 'Warm', 'Cool', 'Cinema', 'Black and white'], about: 'Tints the whole picture. Cinema has cold shadows and warm light' },
    },
  },

  /** The numbers for the frame rate, in the corner of the screen. */
  rate: {
    line: (fps: number, slowest: number, gpu: string, rest: string) => `${fps} FPS · slowest ${slowest} ms · ${gpu}${rest}`,
    gpu: (ms: string) => `GPU ${ms} ms · `,
    net: (ping: number, gap: number) => `ping ${ping} · gap ${gap} ms`,
    size: (width: number, height: number) => `${width} × ${height}`,
  },
};
