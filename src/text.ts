/**
 * Every word that a player can read, and nothing else. To change what the game says, change it here.
 * A line with a gap in it is a function, and says what fills the gap. `index.html` takes its words from here as well, as {{page.play}}.
 * Only the test yard, which players never see, keeps its own words.
 *
 * The game is angry. Every line sounds like a driver who wants to wreck you: short, loud and simple. It never explains and is never nice.
 * But children play it: nobody dies, nobody gets killed, and nothing is morbid or gory. Drivers get wrecked, thrown out and beaten.
 * The loading screen of a match says what the game is and how to win it. From the countdown on the screen stays free of words. Only warnings that somebody has to act on jump up, such as "Incoming!".
 * Nobody shouts or taunts, neither this player nor anybody else. What other drivers feel is a face in a small bubble above their vehicle, in `render/bubbles.ts`.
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
    ranks: 'Leaderboards',
    /** On an iPhone, which shows the whole screen only from the home screen. */
    whole: 'Want full screen? Tap Share, then Add to Home Screen',
    // The season of the rally
    season: 'Rally season',
    stages: 'Stages',
    rivals: 'Rivals',
    fresh: 'New season',
    thanks: 'Roads © OpenStreetMap contributors',
    // The cards
    pick: 'Pick your fight',
    roads: 'Pick your road',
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
    healthy: 'Still healthy',
    raceAgain: 'Go again',
    results: 'Who won?',
    // The buttons on a phone, for people who cannot see their pictures
    reset: 'Back to the road',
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
    tiltToSteer: 'Tilt to steer',
    steering: 'Steering',
    sharp: 'Sensitivity',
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

  /** What each game is called, and how to win it. `line` is on the cards and on the loading screen of a match. Keep it to a sentence or two that sounds good, and leave out the numbers of the rules. */
  games: {
    race: { name: 'Race', line: 'All-out grit and desire. The first to the finish line wins.' },
    flags: { name: 'Capture the flag', line: 'Just your basic capture the flag.' },
    hill: { name: 'King of the Hill', line: 'Your team scores points for being inside the ring.' },
    infected: { name: 'Infected', line: 'Avoid the infected. It spreads like wildfire.' },
    last: { name: 'Last One Rolling', line: 'A race until the end. Just don\'t be last.' },
    hardcore: { name: 'Hardcore', line: 'A race with jeopardy. You get two lives. Use them wisely.' },
    convoy: { name: 'Convoy', line: 'Escort your entire team across the finish line. The first team across wins.' },
    heist: { name: 'Tanker Heist', line: 'Protect your tanker and blow up the other tankers. The first tanker across the finish line wins.' },
    rally: { name: 'Rally', line: 'Just you, the road and the clock.' },
    test: { name: 'Test yard', line: '' },
  },

  /** The maps. Nothing shows `line` yet. */
  maps: {
    canyon: { name: 'Red Canyon', line: 'Jump the river or lose time going round it.' },
    carnival: { name: 'Night Carnival', line: 'A roller coaster in the dark. Fall off and you are done.' },
    cauldron: { name: 'The Cauldron', line: 'One slip and you are in the lava.' },
    dunesea: { name: 'Rally Saudi Arabia', line: 'Stones, deep sand and blind crests. Mind the camels.' },
    dunes: { name: 'Titan Dunes', line: 'Deep sand and giant bones. Do not get stuck.' },
    ember: { name: 'Ember Pit', line: 'Two teams, lakes of lava. Push them in.' },
    frost: { name: 'Frostbite Lake', line: 'The ice breaks. Make it break under them.' },
    harbour: { name: 'Plague Harbour', line: 'The cranes move the maze. The ship brought the plague.' },
    gulch: { name: 'Geyser Gulch', line: 'Two forts. The geysers throw you sky high.' },
    jungle: { name: 'Drowned Jungle', line: 'Climb the cliff. Jump off it. Do not hit a tree.' },
    runaway: { name: 'Runaway Train', line: 'Beat the train, or jump over it.' },
    scrapyard: { name: 'Scrapyard City', line: 'A city of scrap. You are the next piece.' },
    snowpark: { name: 'Snow Park', line: 'Straight down a mountain. Brakes are for cowards.' },
    killardloop: { name: 'Killard Loop', line: 'Laps round the headland. Up the bull field in a spiral, and off the top onto the beach.' },
    killard: { name: 'Killard Point', line: 'Over a house, round an island and into Burney’s Hole. Mind the cows, or do not.' },
    stormcoast: { name: 'Storm Coast', line: 'Stay on the low road and the waves wash you away.' },
    turini: { name: 'Rally Monte Carlo', line: 'Fourteen hairpins off the mountain. Snow, wet, dry, gravel, and then a wall.' },
    vargasen: { name: 'Rally Sweden', line: 'A narrow road through the woods. Snow, blue ice and one enormous jump.' },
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
    bots: { easy: 'Easy', medium: 'Medium', hard: 'Hard', carnage: 'Carnage' },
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

  /** Whoever reads these is about to drive the vehicle, so they are about what it does for them. `move` is its special move, and `does` follows it behind a hyphen: Jets - aerial boost. */
  vehicles: {
    jeep: { name: 'Warhound', line: 'An armoured jeep. Strong at everything.', move: 'Missile', does: 'hunts down whoever is ahead' },
    bike: { name: 'Banshee', line: 'A motorbike. The fastest of them all, but easy to wreck.', move: 'Jets', does: 'aerial boost' },
    buggy: { name: 'Reaper', line: 'A muscle car. Quick, light and mean.', move: 'Fire trail', does: 'burns the tyres off anyone behind you' },
    truck: { name: 'Goliath', line: 'A heavy truck. Slow to start. Good luck stopping it.', move: 'Bumper toss', does: 'throws opponents in the air' },
    tanker: { name: 'Juggernaut', line: 'A huge oil truck. The most boost. Nothing stops it.', move: 'Oil slick', does: 'sends opponents behind you off the track' },
  },
  /** The cars of a rally. */
  cars: {
    tempest: { name: 'Tempest', line: 'A saloon from the nineties with a turbo. Easy to drive, and good on every surface.' },
    valkyrie: { name: 'Valkyrie', line: 'A Group B monster from 1985. The most power, a heavy nose, and no mercy.' },
    stiletto: { name: 'Stiletto', line: 'A wedge from the seventies. Light, short, and only the back wheels pull, so the tail comes round.' },
    basilisk: { name: 'Basilisk', line: 'A hybrid of today, all wings and tyres. It holds the road best and brakes last.' },
  },
  /** The other shape of the bike. */
  chopper: { name: 'Chopper', line: 'A Banshee, but longer, louder and uglier.' },
  /** The other bikes, which drive like the usual one. */
  superbike: { name: 'Superbike', line: 'A Banshee with fangs. It looks fast standing still.' },
  warhog: { name: 'War Hog', line: 'A Banshee that ate another Banshee. Six pipes, no manners.' },
  hellhound: { name: 'Hellhound', line: 'A Banshee back from the dead. Do not pet it.' },

  parts: {
    bar: 'Ram bar', wedge: 'Wedge', plough: 'Plough', plates: 'Scrap plates', chains: 'Chains', saws: 'Saw blades', chopper: 'Chopper', black: 'Black chopper',
    superbike: 'Superbike', warhog: 'War Hog', hellhound: 'Hellhound',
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
    jeep: { move: 'Twin rockets', does: 'hit two opponents at once' },
    bike: { move: 'Glide', does: 'long flight through the air' },
    buggy: { move: 'Fire ring', does: 'burns the tyres of everyone around you' },
    truck: { move: 'Ground slam', does: 'knocks away everyone in front of you' },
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
    /** Starts while somebody is not ready. */
    anyway: 'Start without them',
    youKeep: 'They are all waiting for you!',
    youAnd: (names: string[]) => `Waiting for you and ${names.length > 1 ? `${names.length} slowpokes` : names[0]}`,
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
    partyEnded: 'That party is over',
    partyFull: 'That party is full. Find another',
    otherTab: 'You opened the game in another tab. Pick one',
    noServer: 'The server is down. Try again in a minute',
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
    /** The vehicle in the garage, with the right stick. */
    turn: 'Turn',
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
    out: 'Out',
    /** In the list of everybody during a race: the ping, and how good that is. */
    ping: (ms: number) => `${ms} ms`,
    signal: { good: 'Good', fair: 'Okay', poor: 'Poor', none: 'No signal' },
    bot: 'Bot',
    youWin: 'You win',
    youLose: 'You lose',
    draw: 'Nobody wins',
    wins: (who: string) => `${who} wins`,
    lap: (lap: number, laps: number) => `${lap}/${laps}`,
    toGo: (km: string) => `${km} km`,
    metres: (m: number) => `${m} m`,
    /** Under the name of whoever people watch. */
    watchNext: 'Any key: next',
    watchNextTouch: 'Tap: next',
  },

  /** The only words that jump up while people drive: something big happens on the map. Everything else is a sign, a sound or a number. */
  events: {
    boulder: 'Rockslide!',
    tree: 'Falling tree!',
    avalanche: 'Avalanche!',
    ember: 'Falling lava!',
    wheel: 'The big wheel is loose!',
    train: 'The train is off the rails!',
    wave: 'Big wave!',
    hole: 'Into Burney’s Hole!',
  },

  flags: {
    // The heads of the results
    scores: 'Flags stolen',
    sent: 'Flags saved',
  },
  hill: { held: 'Seconds in the ring' },
  /** The head of a column in the results of both games between two teams. */
  broken: 'Vehicles wrecked',

  infected: {
    round: (n: number, of: number) => `${n}/${of}`,
    // The heads of the results
    points: 'Points',
    people: 'People infected',
    seconds: 'Seconds healthy',
    rounds: 'Rounds survived',
  },

  /** On the sign over the pit lane. */
  pit: { sign: 'PIT' },
  /** The rival of this player, and the price on the head of whoever has wrecked the most others. */
  hunt: {
    placed: (money: string) => `${money} bounty on you`,
    // On the results
    beaten: (money: string, who: string) => `${money} for crushing ${who}`,
    bounties: (money: string) => `${money} in bounties`,
  },
  last: { left: (n: number) => `of ${n}` },

  convoy: { left: (metres: number) => `${metres} m left` },

  heist: {
    // The table after a round: who won it, why, and what comes next
    yourTeamWinsRound: 'You win the round',
    winsRound: (team: string) => `${team} wins the round`,
    youFirst: 'You got home first',
    first: (who: string) => `${who} got home first`,
    late: (furthest: string) => `Time is up. ${furthest}`,
    allGone: (furthest: string) => `All four blew up. ${furthest}`,
    yoursFurthest: 'Yours got furthest',
    furthest: (team: string) => `${team} got furthest`,
    lastRound: 'No more rounds',
    youNext: 'You drive next',
    next: (who: string) => `${who} drives next`,
    roundsWon: 'Rounds won',
    rounds: (n: number) => (n === 1 ? '1 round' : `${n} rounds`),
    chip: (team: string, won: number) => `${team} ${won}`,
    yourTeamWins: 'You win the match',
    winsMatch: (team: string) => `${team} wins the match`,
    /** Two teams have won as many rounds, so something else decides. */
    tieFurther: (a: number, b: number, team: string) => `${a} : ${b}. ${team} got further and wins`,
    tiePoints: (a: number, b: number, team: string) => `${a} : ${b}. ${team} has more points and wins`,
  },

  /** Everything about the ghost of a rally. */
  rally: {
    ghost: (who: string, vehicle: string, time: string) => `Chase the ghost of ${who} in the ${vehicle}, who took ${time}.`,
    best: (time: string) => `Your best time is ${time}.`,
    won: 'Ghost beaten!',
    lost: 'The ghost wins',
    by: (who: string, seconds: string) => `You beat the ghost of ${who} by ${seconds} s`,
    short: (who: string, seconds: string) => `The ghost of ${who} was ${seconds} s faster`,
    record: (seconds: string) => `Your best time so far, by ${seconds} s`,
    first: 'Your first time on this track. Now beat it',
  },

  /** The notes of the co-driver on a rally stage. */
  codriver: {
    hairpin: 'Hairpin',
    jump: 'Jump',
    tightens: 'Tightens',
    /** The ground in the bend, where it is worse than before. */
    slick: { ice: 'Ice', gravel: 'Gravel', snow: 'Snow', deep: 'Deep snow', wet: 'Wet', sand: 'Sand', soft: 'Soft sand' } as Record<string, string>,
    slippery: 'Slippery',
    metres: (n: number) => `${n} m`,
  },

  /** The season of the rally, and the service between its stages. */
  season: {
    title: 'Rally season',
    rules: (stages: number, minutes: number) => `${stages} stages in one car. What breaks stays broken. After each stage your mechanics get ${minutes} minutes, and that is not enough for everything.`,
    /** After a stage. */
    after: (stage: string, time: string, place: string) => `${stage}: ${time}, ${place}.`,
    earned: (money: string) => `You grabbed ${money}.`,
    over: 'Season over',
    prize: (place: string, money: string) => `You are ${place} of the season and get ${money} for it.`,
    champion: 'Champion!',
    choose: 'Choose your car',
    start: (n: number) => `Start stage ${n}`,
    stage: (n: number, name: string) => `Stage ${n}: ${name}`,
    long: (km: string) => `${km} km`,
    you: 'You',
    points: (n: number) => (n === 1 ? '1 pt' : `${n} pts`),
    /** After the first press on New season, because it throws the old one away. */
    sure: 'Really start over?',
    // The service
    service: 'Service',
    left: (n: number) => `${n} min left`,
    late: (seconds: number) => `Over time: +${seconds} s on the next stage`,
    lateRule: (seconds: number) => `Every minute too many costs ${seconds} s on the next stage`,
    minutes: (n: number) => `${n} min`,
    /** Nothing to do for the mechanics, or nothing more. */
    fine: 'Good',
    done: 'Done',
    parts: { engine: 'Engine', radiator: 'Radiator', gearbox: 'Gearbox', brakes: 'Brakes', steering: 'Steering', suspension: 'Suspension', tyres: 'Tyres' },
    /** What somebody feels while a part is broken. */
    does: { engine: 'less pull', radiator: 'cooks the engine', gearbox: 'slow shifts, lower top speed', brakes: 'longer braking', steering: 'pulls to one side', suspension: 'soft springs, less grip', tyres: 'less grip' },
    /** How broken a part is, for people who hear the screen. */
    broken: (part: string, percent: number, does: string) => `${part}: ${percent}% broken. ${does}`,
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
      lava: (n: number) => `fell into the lava ${times(n)}`,
      water: (n: number) => `fell into the water ${times(n)}`,
      thrown: (n: number) => `ate dirt ${times(n)}`,
    },
    startNow: 'Start now',
    ready: 'Ready',
    unready: 'Wait!',
    changeVehicle: 'Change vehicle',
    raceAgain: 'Go again',
    // What comes next, and when
    nextGame: 'Next fight',
    /** While people pick: how long they still can. */
    pickIn: (seconds: number) => `Time to pick: ${seconds}`,
    nextIn: (what: string, seconds: number) => `${what} in ${seconds}`,
    isNext: (what: string) => `Next: ${what}`,
  },

  /** The leaderboards, and the page of everybody with their races. */
  records: {
    tabs: { all: 'Everyone', own: 'You' },
    bot: 'Bot',
    search: 'Hunt down a name',
    orders: { wins: 'Most wins', rate: 'Best win rate', time: 'Best times' },
    // The lists to narrow it down
    when: 'When',
    game: 'Game',
    map: 'Map',
    vehicle: 'Vehicle',
    all: 'All',
    days: (n: number) => (n ? `Last ${n} days` : 'All time'),
    // What stands above the columns
    driver: 'Driver',
    races: 'Races',
    wins: 'Wins',
    rate: 'Win rate',
    average: 'Avg place',
    podiums: 'Top three',
    best: 'Best time',
    place: 'Place',
    time: 'Time',
    day: 'Day',
    gap: 'Gap',
    behind: (seconds: string) => `+${seconds}`,
    // The page of somebody
    lastSeen: (day: string) => `Last seen ${day}`,
    onlyHere: 'Every race you drove in this browser. Nobody else sees this',
    byMap: 'By map',
    byVehicle: 'By vehicle',
    newest: 'Last races',
    metrics: { rate: 'Win rate', place: 'Place', time: 'Time' },
    graphOf: {
      rate: (n: number, days: boolean) => `Win rate over ${n} ${days ? 'days' : 'races'}`,
      place: (n: number, days: boolean) => `Average place over ${n} ${days ? 'days' : 'races'}`,
      time: (map: string) => `Times on ${map}`,
    },
    bestYet: 'Best so far',
    eachRace: 'Each race',
    eachDay: 'Best of the day',
    record: (time: string) => `Best so far ${time}`,
    came: (place: string, map: string) => `${place} on ${map}`,
    // When there is nothing to show
    nameless: 'You are nobody. Get a name and the boards will know you',
    taken: 'A bot has that name already. Get your own and the boards will know you',
    nameIt: 'Get a name',
    nobody: 'Nobody here yet. Go and be the first',
    few: (n: number) => `Nobody has ${n} races here yet`,
    unknown: 'Never heard of them',
    noRaces: 'You have not finished a single race. Go and wreck someone',
    nothing: 'No races like that',
    broken: 'The boards are down. Try again in a minute',
    retry: 'Try again',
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
    steering: {
      tilt: { name: 'Tilt', about: 'Tilt your phone or tablet to steer' },
      swipe: { name: 'Swipe', about: 'Swipe left or right to steer' },
      /** The phone does not let the game know how it is held. */
      refused: 'Your browser blocks motion, so swipe for now. To tilt, allow motion for this site or open the game again',
      unknown: 'No sign of a motion sensor, so swipe to steer',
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
    costs: ['Costs no FPS', 'Costs a little FPS', 'Costs some FPS', 'Eats your FPS'],
    about: (about: string, cost: string) => `${about}. ${cost}.`,
    startedFrom: (level: string) => `Everything is set to ${level}. Now mess with it`,
    showFps: { name: 'Show FPS', about: 'Shows how hard your graphics card is sweating' },
    options: {
      scale: { name: 'Resolution', choices: ['Auto', '50%', '75%', '100%', '125%', '150%', '200%'], about: 'How sharp it all looks. Above 100% smooths jagged edges too' },
      adapt: { name: 'Lower resolution if slow', choices: SWITCH, about: 'Drops the resolution when the game chokes' },
      fps: { name: 'Frames per second', choices: ['Auto', 'No limit', '30', '60'], about: 'Caps the frames per second. Auto lets a big graphics card run free and stops a laptop from cooking' },
      upscale: { name: 'Sharp upscaling', choices: SWITCH, about: 'Sharpens the picture at a low resolution' },
      smooth: { name: 'Anti-aliasing (MSAA)', choices: ['Off', '2×', '4×', '8×'], about: 'Smooths jagged edges. Stays sharp' },
      filter: { name: 'Anti-aliasing filter', choices: ['Off', 'FXAA', 'SMAA', 'TAA'], about: 'More ways to smooth jagged edges. FXAA is fast but soft. SMAA is sharper. TAA is smoothest, but leaves faint trails' },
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
      glow: { name: 'Bloom', choices: STRENGTH, about: 'Lava, fire and sun glow like crazy' },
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
