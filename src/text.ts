/**
 * Every word that a player can read, and nothing else. To change what the game says, change it here.
 * A line with a gap in it is a function, and says what fills the gap. `index.html` takes its words from here as well, as {{page.play}}.
 * Only the test yard, which players never see, keeps its own words.
 *
 * The game is angry. Every line sounds like a driver who wants to wreck you: short, loud and simple. It never explains and is never nice.
 * During a race the screen stays free of words. Only what this player shouts and a few warnings jump up, such as "Eat that!".
 * Other drivers never speak. What they feel is a face in a small bubble above their vehicle, in `render/bubbles.ts`.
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
    find: 'Find a fight',
    meet: 'Fight friends',
    play: 'Fight bots',
    /** On an iPhone, which shows the whole screen only from the home screen. */
    whole: 'Want full screen? Tap Share, then Add to Home Screen',
    // The cards
    pick: 'Pick your fight',
    games: 'Games',
    maps: 'Maps',
    bots: 'Bots',
    // The garage
    speed: 'Speed',
    grip: 'Grip',
    weight: 'Weight',
    parts: 'Looks',
    addons: 'Add-ons',
    // The room
    shareCode: 'Drag your friends in',
    code: 'Party code',
    shareLink: 'Hit it to send the link',
    enterCode: 'Got a code?',
    otherGame: 'Change the fights and the rules',
    change: 'Fights and rules',
    swap: 'Change vehicle',
    // The fights and the rules of a party
    plan: 'Your fights, your rules',
    more: 'Add a fight',
    // In a race
    healthy: 'Still alive',
    raceAgain: 'Go again',
    results: 'Who won?',
    // The buttons on a phone, for people who cannot see their pictures
    reset: 'Back to the road',
    behind: 'Look behind',
    bomb: 'Drop a bomb',
    move: 'Special move',
    // After a race
    watch: 'Watch',
    vote: 'Pick the next fight',
    somethingElse: 'Something else',
    turn: 'Turn your phone sideways!',
    // The settings
    back: 'Back',
    settings: 'Settings',
    close: 'Close',
    general: 'General',
    controls: 'Controls',
    controlsHint: 'Hit one to change it',
    music: 'Music',
    sounds: 'Sounds',
    graphics: 'Graphics',
    showFps: 'Show FPS',
    autoGas: 'Automatic gas',
    damage: 'Crash damage',
    blood: 'Blood',
    on: 'On',
    off: 'Off',
    usualControls: 'Reset controls',
    done: 'Done',
    quit: 'Give up',
    options: 'Graphics options',
    customGraphics: 'Custom graphics',
    aboutCustom: 'Break it however you like. Yellow is what you changed',
    startFrom: 'Start from',
    // The name and the picture
    nameAndPicture: 'Who are you?',
    yourName: 'Your name',
    optional: 'Or stay nobody',
    yourPicture: 'Your picture',
    /** The keys on the screen, on which gamepads spell a name. */
    letters: 'Letters',
    sound: 'Sound',
    /** The bars of the connection. Holding them shows the list of everybody. */
    signal: 'Connection',
    board: 'Leaderboard',
  },

  /** What each game is called, and what it is about in a few words. */
  games: {
    race: { name: 'Race', line: '20 maniacs, one road. Get there first.' },
    flags: { name: 'Capture the flag', line: 'Steal their flag. Smash anyone who touches yours.' },
    hill: { name: 'King of the Hill', line: 'Take the ring. Throw everyone else out.' },
    infected: { name: 'Infected', line: 'One touch and you are infected. Run, or hunt them all down.' },
    last: { name: 'Last One Rolling', line: 'Last place blows up. Then the next one. Outlive them all.' },
    hardcore: { name: 'Hardcore', line: 'Two lives. Lose both and you are dead.' },
    convoy: { name: 'Convoy', line: 'Four gangs of five. Get all five of yours home first.' },
    heist: { name: 'Tanker Heist', line: 'Get your tanker home. Blow up the other three.' },
    test: { name: 'Test yard', line: '' },
  },

  /** The maps. Nothing shows `line` yet. */
  maps: {
    canyon: { name: 'Red Canyon', line: 'Jump the river or lose time going round it.' },
    carnival: { name: 'Night Carnival', line: 'A roller coaster in the dark. Fall off and you are done.' },
    cauldron: { name: 'The Cauldron', line: 'One slip and you burn in the lava.' },
    dunes: { name: 'Titan Dunes', line: 'Deep sand and giant bones. Yours are next.' },
    ember: { name: 'Ember Pit', line: 'Two teams, lakes of lava. Push them in.' },
    frost: { name: 'Frostbite Lake', line: 'The ice breaks. Make it break under them.' },
    gulch: { name: 'Geyser Gulch', line: 'Two forts. The geysers throw you sky high.' },
    jungle: { name: 'Drowned Jungle', line: 'Climb the cliff. Jump off it. Do not hit a tree.' },
    runaway: { name: 'Runaway Train', line: 'Beat the train or get flattened.' },
    scrapyard: { name: 'Scrapyard City', line: 'A city of scrap. You are the next piece.' },
    snowpark: { name: 'Snow Park', line: 'Straight down a mountain. Brakes are for cowards.' },
    stormcoast: { name: 'Storm Coast', line: 'Stay on the low road and the waves drown you.' },
  },
  /** How hard a map is, for people who cannot see its skulls. */
  hard: { 1: 'easy', 2: 'medium', 3: 'hard' },
  mapCard: (map: string, hard: string) => `${map}, ${hard}`,

  /** The cards on which people pick a game and a map. */
  pick: {
    /** The card that leaves the game and the map to luck. */
    any: 'Shock me',
    anyLine: 'Any fight, anywhere. Deal with it.',
    /** How hard the bots play. */
    bots: { easy: 'Easy', carnage: 'Carnage' },
    next: 'Next',
    done: 'Done',
    /** Puts one more game behind the ones that the party has picked. */
    add: 'Add it',
  },

  /** The screen on which a party puts its games in a row and sets the rules. */
  plan: {
    /** On the card of the game that comes next. */
    next: 'Next',
    inOrder: 'You play them in this order, over and over',
    single: 'One fight, then you all vote for the next. Add more to pick the order yourself',
    cut: (game: string) => `Throw out ${game}`,
    // Over the card in the room
    turn: (n: number, of: number) => `Fight ${n} of ${of}`,
    rule: (rule: string, is: string) => `${rule}: ${is}`,
  },

  /** `move` is the special move of a vehicle, and `does` follows it on the same line. */
  vehicles: {
    jeep: { name: 'Warhound', line: 'An armoured jeep. Beats you at everything.', move: 'Missile', does: 'hunts down whoever is ahead' },
    bike: { name: 'Banshee', line: 'A motorbike. Fastest thing here. One hit and you are toast.', move: 'Jets', does: 'jump right over them' },
    buggy: { name: 'Reaper', line: 'A muscle car. Quick, light and mean.', move: 'Fire trail', does: 'burns the tyres off anyone behind you' },
    truck: { name: 'Goliath', line: 'A heavy truck. Slow to start. Good luck stopping it.', move: 'Bumper', does: 'throws them in the air' },
    tanker: { name: 'Juggernaut', line: 'A huge oil truck. The most boost. Nothing stops it.', move: 'Oil slick', does: 'sends them spinning' },
  },
  /** The other shape of the bike. */
  chopper: { name: 'Chopper', line: 'A Banshee, but longer, louder and uglier.' },

  parts: {
    bar: 'Ram bar', wedge: 'Wedge', plough: 'Plough', plates: 'Scrap plates', chains: 'Chains', saws: 'Saw blades', chopper: 'Chopper', black: 'Black chopper',
    flag: 'Torn flag', spikes: 'Spikes', claws: 'Claws', horns: 'Horns', skull: 'Skull',
  },

  /** The add-ons: what gets better with each of them, and what gets worse. */
  addons: {
    chained: { name: 'Tyre chains', gain: 'Bites into every road', cost: 'Lower top speed' },
    solid: { name: 'Solid tyres', gain: 'Never go flat. Crashes hardly shake you', cost: 'Less grip' },
    soft: { name: 'Soft tyres', gain: 'Faster on dry roads, and they bite', cost: 'Slides all over mud, snow and wet roads' },
    charger: { name: 'Quick charger', gain: 'Hit them with your special move sooner', cost: 'Burns through boost' },
    tank: { name: 'Big tank', gain: 'Boost for longer', cost: 'Wait longer for your special move' },
    daredevil: { name: 'Daredevil engine', gain: 'Crazy stunts give you more boost', cost: 'Get wrecked and lose all your boost' },
    redline: { name: 'Red line engine', gain: 'Keep boosting on an empty tank', cost: 'Slower until it cools. Push it too far and it blows' },
    ram: { name: 'Ram plate', gain: 'Hits twice as hard, and shrugs off head-on crashes', cost: 'Slower to speed up' },
    rack: { name: 'Bomb rack', gain: 'Two bombs, loaded from the start', cost: 'Hits from the side and from behind hurt more' },
    wings: { name: 'Stunt wings', gain: 'Steer in the air and land it', cost: 'Hits throw you further' },
    magnet: { name: 'Magnet', gain: 'Rips in pickups from further away', cost: 'Missiles find you from further away' },
    jack: { name: 'Repair kit', gain: 'Wheels and tyres come back sooner', cost: 'Slower engine, and no bombs' },
  },
  /** The other special move of each vehicle, written like the usual ones in `vehicles`. */
  others: {
    jeep: { move: 'Twin rockets', does: 'hit two of them at once' },
    bike: { move: 'Glide', does: 'stay up and leave them in the dirt' },
    buggy: { move: 'Fire ring', does: 'burns everyone who gets too close' },
    truck: { move: 'Ground slam', does: 'knocks away everyone beside you and in front' },
    tanker: { move: 'Fire barrels', does: 'roll down the road and blow up' },
  },
  /** The screen for the add-ons. */
  rig: {
    slots: { tyres: 'Tyres', engine: 'Engine', body: 'Body', move: 'Special move', pit: 'Spare' },
    /** What is there without an add-on. */
    bare: { tyres: 'Normal tyres', engine: 'Normal engine', body: 'Nothing', pit: 'None' },
    bareSays: { tyres: 'Boring. They work', engine: 'Boring. It works', body: 'Nothing to hide behind', pit: 'No swaps. Live with what you have' },
    fitted: 'Fitted',
    yours: 'Yours',
    free: 'Free',
    /** The truck has chains that never come off. */
    built: 'Built in',
    /** On an add-on that this player tries on. */
    buy: (price: string) => `Buy for ${price}`,
    seconds: (n: number) => `Ready every ${n} seconds`,
    noPickups: 'Useless here. This game has no pickups',
    /** Under the spare for the pit lane. */
    pitHow: 'Tear through the pit lane to swap it in',
    noPit: 'No pit lane here. Only in races',
    noHeist: 'No add-ons in Tanker Heist',
    meters: { speed: 'Speed', pull: 'Acceleration', grip: 'Grip', boost: 'Boost', move: 'Special move', tough: 'Strength' },
    more: 'better',
    less: 'worse',
  },

  garage: {
    /** In a convoy a friend was quicker to pick this vehicle. */
    taken: (vehicle: string, by: string) => `${vehicle}, stolen by ${by}`,
    buy: 'Buy',
    /** How much money this player has. */
    money: (money: string) => `You have ${money}`,
    /** On a part that this player owns, and on one that is on the vehicle. */
    owned: 'Yours',
    worn: 'On',
    /** Where on the vehicle a part goes: the heads of the columns. */
    places: { front: 'Front', sides: 'Sides', top: 'Top', trophy: 'Trophy', frame: 'Bike' },
    tryOn: 'Pick something ugly',
    /** How much money is missing for a part. */
    short: (money: string) => `Too poor. ${money} short`,
    race: 'Race',
    /** The same button in every game that is not a race. */
    play: 'Fight',
    ready: 'Ready',
  },

  /** The room where a party meets, and what the game says about the connection. */
  room: {
    start: 'Start',
    ready: 'Ready',
    /** Takes that back. */
    unready: 'Wait!',
    /** Whoever is ready wants to know who is not. */
    waiting: (names: string[]) => (names.length > 2 ? `Waiting for ${names.length} slowpokes` : `Waiting for ${names.join(' and ')}`),
    timeUp: 'Time is up! Hit Ready',
    youKeep: 'They are all waiting for you!',
    jumpIn: 'Jump in',
    racing: 'Racing',
    findMatch: 'Find a fight',
    leaveMatch: 'Run away',
    /** What comes after this race, and where. The same game again does not say its name. */
    match: (game: string | null, map: string) => `${game === null ? '' : `${game}, `}${map}`,
    /** How many people are in open matches. */
    online: (people: number) => (people === 1 ? 'One player is out there. Get them' : `${people} players are out there. Get them`),
    // What stands above the vehicles
    alone: 'Nobody here. Send the code, or find a fight',
    botsFill: 'Bots take the empty places. Wreck them too',
    serverBusy: 'Server is full. You are in when a race ends',
    canJumpIn: 'They started without you. Jump in!',
    /** For whoever is not in the race that is on. The first part is one of the three above it. */
    missed: (what: string) => `${what}. You are in the next one`,
    theyRace: 'They started without you',
    watching: (names: string[]) => (names.length > 1 ? `${names.length} players are still staring at the race` : `${names[0]} is still staring at the race`),
    /** In a heist nobody drives what they have picked. */
    heistVehicles: 'Forget your own vehicle. Each team gets one tanker and four rocket jeeps',
    /** In a convoy a friend already has the vehicle that this player wanted. */
    youGet: (vehicle: string) => `Too slow! You get the ${vehicle}`,
    friendHas: (friend: string, wanted: string, vehicle: string) => `Too slow! ${friend} took the ${wanted}. You get the ${vehicle}`,
    linkCopied: 'Link copied. Go get them',
    // The connection
    connecting: 'Breaking in…',
    seeking: 'Finding someone to wreck…',
    reconnecting: 'Lost you. Getting back in…',
    newVersion: 'New version. Loading…',
    serverFull: 'Server is full. Try again in a minute',
    partyRacing: 'Your party is still racing. Wait',
    partyEnded: 'That party is dead',
    partyFull: 'That party is full. Find another',
    otherTab: 'You opened the game in another tab. Pick one',
    noServer: 'The server is dead. Try again in a minute',
  },

  /** The box for the name, which also asks for the code of a party. */
  badge: {
    name: 'Your name',
    optional: 'Or stay nobody',
    code: 'Party code',
    fromFriend: 'From a friend',
    badCode: 'Wrong! 3 to 12 letters or numbers',
  },

  /** What the buttons of a gamepad do. It stands at the bottom of every menu, behind the sign of the button. */
  tips: {
    pick: 'Select',
    back: 'Back',
    change: 'Change',
    cancel: 'Cancel',
    tab: 'Tab',
    section: 'Section',
    options: 'Options',
    vehicle: 'Vehicle',
    tryOn: 'Try on',
    slot: 'Slot',
    map: 'Map',
    picture: 'Picture',
    erase: 'Delete',
    /** On the widest key. */
    space: 'Space',
  },

  /** The pictures that people can pick for themselves, for people who cannot see them. */
  faces: { wolf: 'wolf', skull: 'skull', cat: 'cat', robot: 'robot', croc: 'croc', bull: 'bull', ghost: 'ghost', shark: 'shark', pilot: 'pilot', frog: 'frog', fox: 'fox', panda: 'panda' },

  you: 'You',
  somebody: 'Someone',
  bots: {
    ziggy: 'Zigzag', dusty: 'Dust-Up', rusty: 'Rusty Nails', skids: 'Tripwire', bigAl: 'Bulldozer Al', tank: 'Wrecking Paul', roxy: 'Roxy Riot',
    crow: 'Carrion Crow', marge: 'Sunday Marge', biscuit: 'Soft Biscuit', turboTina: 'Turbo Tina', bonk: 'Headbutt Hank', wobble: 'Slow Mo', mudge: 'Grudge',
    sprocket: 'Feather', pickles: 'Slippery Pickles', granny: 'Granny Grenade', clutch: 'Captain Clutch', pepper: 'Ghost Pepper', spud: 'Couch Spud',
  },
  /** The two teams of an arena, and the four of Convoy and Tanker Heist. */
  teams: ['Blue', 'Purple'],
  crews: ['Yellow', 'Red', 'Blue', 'Purple'],

  /** What stands over the picture in every race. */
  race: {
    ending,
    go: 'Kill!',
    out: 'Dead',
    /** In the list of everybody during a race: the ping, and how good that is. */
    ping: (ms: number) => `${ms} ms`,
    signal: { good: 'Good', fair: 'Okay', poor: 'Poor', none: 'No signal' },
    bot: 'Bot',
    youWin: 'You crushed them',
    youLose: 'You got crushed',
    draw: 'Nobody wins',
    wins: (who: string) => `${who} wins`,
    lap: (lap: number, laps: number) => `${lap}/${laps}`,
    toGo: (km: string) => `${km} km`,
    metres: (m: number) => `${m} m`,
    /** Under the name of whoever people watch. */
    watchNext: 'Any key: next',
    watchNextTouch: 'Tap: next',
    // Words that jump up for a moment, one of each list by lot. Only what hurts somebody is worth a word, so all other stunts have none.
    praise: {
      air: [], slide: [], exit: [], landing: [], pass: [],
      ram: ['Get wrecked!', 'Out of my way!', 'Take that!', 'Stay down!'],
      bomb: ['Boom! Eat that!', 'Blown to bits!', 'Stay down!'],
      strike: ['Buried you!', 'Stay down!'],
    },
    /** The special move of this player has hit somebody. */
    hit: {
      missile: ['Eat that!', 'Got you!', 'Boom!'],
      flip: ['Get off my road!', 'Fly, sucker!'],
      // Others drive into these long after they were laid.
      fire: [], oil: [],
      hop: [],
      rockets: ['Eat that!', 'Got you!'],
      glide: [],
      ring: ['Burn!', 'Back off!'],
      slam: ['Back off!', 'Get away from me!'],
      barrels: ['Boom! Eat that!', 'Got you!'],
    },
    /** Somebody has used their special move at just the right moment. */
    skill: { missile: 'Dead in my sights!', flip: 'Get off my road!', fire: 'Too close!', oil: 'Let them burn!', hop: 'Crushed it!', rockets: '', glide: 'Crushed it!', ring: '', slam: '', barrels: '' },
    /** This player brings down the disaster of the map. */
    strike: { rocks: 'Crush them!', logs: 'Flatten them!', snow: 'Bury them!', lava: 'Burn them all!' },
    lastLife: 'Die again and you are done!',
    /** A missile or a disaster comes for this player. */
    incoming: 'Incoming!',
  },

  /** What only some maps say. */
  signs: {
    /** Night Carnival. */
    carnival: { teeth: 'Dodge the teeth!', bite: 'Chomp!', wheel: 'Giant wheel! Run!' },
    /** Storm Coast: before a fork, and when it is too late to leave the low road. */
    coast: { fork: 'Wave! Get up high!', road: 'Hold on or drown!' },
    /** Runaway Train. */
    train: { warn: 'Train! Beat it or die!', train: 'Flattened!', hop: 'Too slow, train!', loose: 'The train is loose! Run!' },
  },

  flags: {
    youHave: 'Got it! Run it home!',
    /** One of the others has the flag of this player's team. */
    stolen: 'They stole our flag! Smash them!',
    youScored: 'Take that!',
    weScored: 'We scored! Hit them again!',
    theyScored: 'They scored! Make them pay!',
    // The heads of the results
    scores: 'Flags stolen',
    sent: 'Flags saved',
  },
  hill: { held: 'Seconds in the ring' },
  /** The head of a column in the results of both games between two teams. */
  broken: 'Vehicles wrecked',

  infected: {
    youFirst: 'Infect them all!',
    first: (who: string) => `${who} is infected! Run!`,
    everybody: 'Nobody got away!',
    youSurvived: (points: number) => `They never got you! +${points}`,
    survived: (people: number) => `${people} got away!`,
    /** Somebody infected has touched this player, or they fell into the lava or the lake. */
    caught: (by: string) => `${by} got you!`,
    /** Follows the line above while others are still healthy. */
    huntOthers: ' Drag them down too!',
    theLava: 'The lava',
    theLake: 'The lake',
    youAreLast: 'Last one alive! Run!',
    youInfected: (who: string, points: number) => `Got you, ${who}! +${points}`,
    oneLeft: (who: string) => `Only ${who} is left! Get them!`,
    round: (n: number, of: number) => `${n}/${of}`,
    // The heads of the results
    points: 'Points',
    people: 'People infected',
    seconds: 'Seconds alive',
    rounds: 'Rounds survived',
  },

  /** On the sign over the pit lane. */
  pit: { sign: 'PIT' },
  /** The rival of this player, and the price on the head of whoever has wrecked the most others. */
  hunt: {
    youWanted: 'They all want you dead!',
    got: (money: string) => `Dead! ${money} for me!`,
    // On the results
    beaten: (money: string, who: string) => `${money} for crushing ${who}`,
    bounties: (money: string) => `${money} in bounties`,
  },
  last: { left: (n: number) => `of ${n}` },

  convoy: { left: (metres: number) => `${metres} m left` },

  heist: {
    /** What this player has to do, in big words before the round. */
    orders: { drives: 'Get this tanker home\nor die trying!', guards: 'Guard our tanker!\nBlow up theirs!', hunts: 'Blow up their tankers!' },
    missed: 'Go back! You missed a checkpoint!',
    youMadeIt: 'Home! Nobody stops you!',
    yoursMadeIt: 'Our tanker is home! Suck it up!',
    madeIt: (team: string) => `${team} got home first!`,
    yoursGone: 'They blew up our tanker!',
    youBlewUp: (team: string) => `Boom! You killed ${team}!`,
    gone: (team: string) => `${team} is dead!`,
    youBurn: 'One more hit and you blow up!',
    yoursBurns: 'Our tanker is burning! Guard it!',
    // The table after a round: who won it, why, and what comes next
    outOfTime: 'Out of time!',
    yourTeamWinsRound: 'You crushed them!',
    winsRound: (team: string) => `${team} beat you!`,
    youFirst: 'You got home first',
    first: (who: string) => `${who} got home first`,
    late: (furthest: string) => `Too slow, all of you. ${furthest}`,
    allGone: (furthest: string) => `All four blew up. ${furthest}`,
    yoursFurthest: 'Yours got furthest',
    furthest: (team: string) => `${team} got furthest`,
    lastRound: 'No more rounds',
    youNext: 'You drive next. Do not blow it!',
    next: (who: string) => `${who} drives next`,
    roundsWon: 'Rounds won',
    rounds: (n: number) => (n === 1 ? '1 round' : `${n} rounds`),
    chip: (team: string, won: number) => `${team} ${won}`,
    yourTeamWins: 'You crushed them all!',
    winsMatch: (team: string) => `${team} crushed you!`,
    /** Two teams have won as many rounds, so something else decides. */
    tieFurther: (a: number, b: number, team: string) => `${a} : ${b}. ${team} got further and wins`,
    tiePoints: (a: number, b: number, team: string) => `${a} : ${b}. ${team} has more points and wins`,
  },

  results: {
    earned: (money: string) => `You grabbed ${money}`,
    /** What people did best. The name of one of them stands in front. */
    did: {
      air: (n: number) => `flew ${n} m`,
      slide: (n: number) => `slid ${n} m`,
      ram: (n: number) => `rammed people ${times(n)}`,
      bomb: (n: number) => `bombed people ${times(n)}`,
      move: (n: number) => `blasted people ${times(n)}`,
      lava: (n: number) => `burned in the lava ${times(n)}`,
      water: (n: number) => `sank like a stone ${times(n)}`,
      thrown: (n: number) => `ate dirt ${times(n)}`,
    },
    startNow: 'Start now',
    ready: 'Ready',
    unready: 'Wait!',
    changeVehicle: 'Change vehicle',
    raceAgain: 'Go again',
    // What comes next, and when
    nextGame: 'Next fight',
    nextIn: (what: string, seconds: number) => `${what} in ${seconds}`,
    isNext: (what: string) => `Next: ${what}`,
  },

  settings: {
    levels: {
      auto: { name: 'Auto', about: 'Takes all that this device can give' },
      low: { name: 'Low', about: 'Ugly but fast. For old phones' },
      medium: { name: 'Medium', about: 'For laptops, tablets and phones' },
      high: { name: 'High', about: 'For real computers' },
      ultra: { name: 'Ultra', about: 'Weak graphics cards will choke' },
      extreme: { name: 'Extreme', about: 'Only for monster graphics cards' },
      custom: { name: 'Custom', about: 'You break it, you fix it' },
    },
    harm: {
      off: { name: 'Off', about: 'Nothing bends and trees stay up. It drives like it always did' },
      looks: { name: 'Cosmetic', about: 'Dents, lost parts and falling trees, but it drives like it always did' },
      full: { name: 'Full', about: 'Crashes hurt your engine and wheels too' },
    },
    autoNow: (about: string, level: string) => `${about}: ${level.toLowerCase()}`,
    changed: (level: string, n: number) => `${level} with ${n} ${n === 1 ? 'change' : 'changes'}`,
    startingFrom: (about: string, level: string) => `${about}, starting from ${level}`,
    /** Some graphics only change when the game loads again. During a race that waits. */
    loadsAgain: 'Close this and the game reloads',
    changesLater: 'Some of it waits until you are back at the start',
    controls: {
      go: 'Gas', brake: 'Brake', left: 'Left', right: 'Right', handbrake: 'Handbrake', boost: 'Boost', bomb: 'Drop a bomb', move: 'Special move', behind: 'Look behind', view: 'Change camera', reset: 'Back to the road', board: 'Leaderboard',
    },
    pressKey: 'Hit a key',
    pressButton: 'Hit a button',
    pressEither: 'Hit a key or button',
    keys: { pageUp: 'Page up', pageDown: 'Page down', numpad: (key: string) => `Num ${key}` },
  },

  /** The page with every single thing about the picture. `choices` are in the order of `CHOICES` in `render/level.ts`. */
  graphics: {
    groups: { picture: 'Picture', edges: 'Anti-aliasing', detail: 'Detail', light: 'Light and shadow', mirrors: 'Reflections', camera: 'Camera', colour: 'Colour' },
    switch: SWITCH,
    costs: ['Costs no FPS', 'Costs a little FPS', 'Costs some FPS', 'Eats your FPS alive'],
    about: (about: string, cost: string) => `${about}. ${cost}.`,
    startedFrom: (level: string) => `Everything is set to ${level}. Now mess with it`,
    showFps: { name: 'Show FPS', about: 'Shows how hard your graphics card is sweating' },
    options: {
      scale: { name: 'Resolution', choices: ['Auto', '50%', '75%', '100%', '125%', '150%', '200%'], about: 'How sharp it all looks. Above 100% kills jagged edges too' },
      adapt: { name: 'Lower resolution if slow', choices: SWITCH, about: 'Drops the resolution when the game chokes' },
      fps: { name: 'Frames per second', choices: ['No limit', '30', '60'], about: 'Caps the frames per second. Stops a laptop from cooking' },
      upscale: { name: 'Sharp upscaling', choices: SWITCH, about: 'Sharpens the picture at a low resolution' },
      smooth: { name: 'Anti-aliasing (MSAA)', choices: ['Off', '2×', '4×', '8×'], about: 'Kills jagged edges. Stays sharp' },
      filter: { name: 'Anti-aliasing filter', choices: ['Off', 'FXAA', 'SMAA', 'TAA'], about: 'More ways to kill jagged edges. FXAA is fast but soft. SMAA is sharper. TAA is smoothest, but leaves faint trails' },
      wide: { name: 'Field of view', choices: ['Narrow', 'Normal', 'Wide', 'Wider', 'Widest'], about: 'How much you see left and right. Wider feels faster' },
      textures: { name: 'Textures', choices: ['Lowest', 'Low', 'Medium', 'High', 'Ultra'], about: 'Dirt and rock up close. Ultra loads slowly' },
      sharp: { name: 'Anisotropic filtering', choices: ['Off', '2×', '4×', '8×', '16×'], about: 'Keeps the road sharp far ahead' },
      relief: { name: 'Deep ground and rock', choices: ['Off', 'Near', 'Full'], about: 'Stones and cracks you can almost feel' },
      view: { name: 'View distance', choices: ['Near', 'Medium', 'Far', 'Farthest'], about: 'How far you see plants and buildings' },
      land: { name: 'Plants and stones', choices: ['Few', 'Many', 'Most', 'Lush'], about: 'More plants, stones and dust to tear up. Lush adds thick grass' },
      tracks: { name: 'Tyre tracks', choices: ['Off', 'Short', 'Long'], about: 'Scars that your tyres leave. Short ones fade after 10 seconds' },
      cars: { name: 'Vehicle detail', choices: ['Low', 'Medium', 'High', 'Ultra'], about: 'How good they look before you wreck them' },
      real: { name: 'Realistic look', choices: SWITCH, about: 'Real metal, bark and tar. Wrecks bend, tear and get filthy' },
      shadows: { name: 'Shadows', choices: ['Off', 'Low', 'Medium', 'High', 'Ultra', 'Extreme'], about: 'Sharper shadows, seen from further away' },
      distant: { name: 'Far shadows', choices: SWITCH, about: 'Shadows up to 270 metres away' },
      soft: { name: 'Soft shadows', choices: SWITCH, about: 'Shadows blur at the edges, like real ones' },
      fine: { name: 'Light quality', choices: ['Medium', 'High', 'Extreme'], about: 'Better shade, light beams and puddles' },
      corners: { name: 'Ambient occlusion', choices: ['Off', 'Low', 'Medium', 'High'], about: 'Dirty shade in corners and under things' },
      dark: { name: 'Occlusion strength', choices: AMOUNT, about: 'How dark those corners get' },
      around: { name: 'Occlusion reach', choices: ['Short', 'Normal', 'Long'], about: 'How far that shade creeps' },
      bounce: { name: 'Bounced light', choices: STRENGTH, about: 'Lava and bright ground light up what is near' },
      beams: { name: 'Light beams', choices: ['Off', 'Simple', 'Full'], about: 'Sunlight cuts through the air. Full looks best, and needs shadows' },
      rays: { name: 'Beam strength', choices: AMOUNT, about: 'How hard the beams hit' },
      fire: { name: 'Light from fire', choices: STRENGTH, about: 'Fire and explosions light up everything near' },
      leaves: { name: 'Light through leaves', choices: STRENGTH, about: 'Leaves and grass glow against the sun' },
      shine: { name: 'Reflections on vehicles', choices: ['Low', 'Medium', 'High', 'Ultra'], about: 'How clearly the world shows on your vehicle' },
      paint: { name: 'Glossy paint', choices: SWITCH, about: 'Paint so shiny it hurts' },
      river: { name: 'Reflections in rivers', choices: SWITCH, about: 'Rivers mirror the land and the vehicles' },
      puddles: { name: 'Reflections in puddles', choices: SWITCH, about: 'Puddles mirror what is around them' },
      glow: { name: 'Bloom', choices: STRENGTH, about: 'Lava, fire and sun glow like hell' },
      flare: { name: 'Lens flare', choices: STRENGTH, about: 'Spots of light when you stare at the sun' },
      streaks: { name: 'Motion blur', choices: STRENGTH, about: 'Speed blurs the picture. Turn it off if you feel sick' },
      heat: { name: 'Hot air', choices: STRENGTH, about: 'The air boils over lava and hot sand' },
      blur: { name: 'Depth of field', choices: ['Off', 'Garage', 'Light', 'Strong'], about: 'Blurs what is out of focus. Garage only blurs the garage. Light and Strong also blur races' },
      fringe: { name: 'Chromatic aberration', choices: STRENGTH, about: 'Coloured edges at the sides, like a cheap lens' },
      vignette: { name: 'Vignette', choices: STRENGTH, about: 'Darkens the corners of the picture' },
      sharpen: { name: 'Sharpen', choices: STRENGTH, about: 'Makes small things stand out' },
      grain: { name: 'Film grain', choices: STRENGTH, about: 'Dirt on the picture, like an old film' },
      curve: { name: 'Tone mapping', choices: ['Neutral', 'ACES', 'AgX', 'Reinhard'], about: 'How bright light hits you. ACES hits hardest. AgX is softer. Reinhard is flat' },
      bright: { name: 'Brightness', choices: STEPS, about: 'Too dark? Turn it up' },
      contrast: { name: 'Contrast', choices: STEPS, about: 'Darker darks, brighter lights' },
      colours: { name: 'Colour strength', choices: STEPS, about: 'How loud the colours are' },
      mood: { name: 'Colour style', choices: ['Natural', 'Warm', 'Cool', 'Cinema', 'Black and white'], about: 'The colour of your rage. Cinema has cold shadows and warm light' },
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
