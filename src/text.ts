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
    find: 'Find match',
    meet: 'Play with friends',
    play: 'Play offline',
    /** On an iPhone, which shows the whole screen only from the home screen. */
    whole: 'For full screen, tap Share, then Add to Home Screen',
    // The cards
    pick: 'Pick a game',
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
    shareCode: 'Share your party code',
    code: 'Party code',
    shareLink: 'Press to share the link',
    enterCode: 'Enter a code',
    otherGame: 'Pick another game',
    change: 'Change',
    swap: 'Change vehicle',
    // In a race
    healthy: 'Players still healthy',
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
    somethingElse: 'Pick another game',
    turn: 'Turn your phone sideways',
    // The settings
    back: 'Back',
    settings: 'Settings',
    close: 'Close',
    general: 'General',
    controls: 'Controls',
    controlsHint: 'Pick one to change it',
    music: 'Music',
    sounds: 'Sounds',
    graphics: 'Graphics',
    showFps: 'Show FPS',
    autoGas: 'Automatic gas',
    on: 'On',
    off: 'Off',
    usualControls: 'Reset controls',
    done: 'Done',
    quit: 'Leave the race',
    options: 'Graphics options',
    customGraphics: 'Custom graphics',
    aboutCustom: 'Change any option you like. Yellow means you changed it',
    startFrom: 'Start from',
    // The name and the picture
    nameAndPicture: 'Your name and picture',
    yourName: 'Your name',
    optional: 'Optional',
    yourPicture: 'Your picture',
    /** The keys on the screen, on which gamepads spell a name. */
    letters: 'Letters',
    sound: 'Sound',
  },

  /** What each game is called, and what it is about in a few words. */
  games: {
    race: { name: 'Race', line: '20 racers. The first to the finish wins.' },
    flags: { name: 'Capture the flag', line: 'Two teams. Take the other team\'s flag to your base.' },
    hill: { name: 'King of the Hill', line: 'Two teams. Stay in the ring to score, and keep the other team out.' },
    infected: { name: 'Infected', line: 'One player starts infected. If they touch you, you are infected too.' },
    last: { name: 'Last One Rolling', line: 'The player in last place blows up, again and again. Be the last one left.' },
    hardcore: { name: 'Hardcore', line: 'You have two lives. Lose both and you are out.' },
    convoy: { name: 'Convoy', line: 'Four teams of five. The first team with all five at the finish wins.' },
    heist: { name: 'Tanker Heist', line: 'Four teams, each with a tanker. Get yours to the finish first.' },
    test: { name: 'Test yard', line: '' },
  },

  /** The maps. Nothing shows `line` yet. */
  maps: {
    canyon: { name: 'Red Canyon', line: 'Jump the river, or take the longer road around it.' },
    carnival: { name: 'Night Carnival', line: 'Three laps of a roller coaster at night. Do not fall off.' },
    cauldron: { name: 'The Cauldron', line: 'Laps around the top of a volcano. Do not fall into the lava.' },
    dunes: { name: 'Titan Dunes', line: 'A desert with deep sand and giant bones.' },
    ember: { name: 'Ember Pit', line: 'An arena with lakes of lava, for two teams.' },
    frost: { name: 'Frostbite Lake', line: 'A frozen lake, for two teams. The ice can break under you.' },
    gulch: { name: 'Geyser Gulch', line: 'A canyon with a fort at each end. The geysers throw you into the air.' },
    jungle: { name: 'Drowned Jungle', line: 'Drive between giant trees, climb a cliff and jump off it.' },
    runaway: { name: 'Runaway Train', line: 'A train crosses the road. Beat it, or leap over it from the cliffs.' },
    scrapyard: { name: 'Scrapyard City', line: 'A desert city built out of scrap.' },
    snowpark: { name: 'Snow Park', line: 'A race straight down a snowy mountain. Do not fall off the edge.' },
    stormcoast: { name: 'Storm Coast', line: 'A race down the cliffs. Big waves wash over the low road.' },
  },
  /** How hard a map is, for people who cannot see its skulls. */
  hard: { 1: 'easy', 2: 'medium', 3: 'hard' },
  mapCard: (map: string, hard: string) => `${map}, ${hard}`,

  /** The cards on which people pick a game and a map. */
  pick: {
    /** The card that leaves the game and the map to luck. */
    any: 'Surprise me',
    anyLine: 'You get a random game on a random map.',
    /** How hard the bots play. */
    bots: { easy: 'Easy', carnage: 'Carnage' },
    next: 'Next',
    done: 'Done',
  },

  /** `move` is the special move of a vehicle, and `does` follows it on the same line. */
  vehicles: {
    jeep: { name: 'Warhound', line: 'An armoured jeep. Good at everything.', move: 'Missile', does: 'chases the vehicle ahead' },
    bike: { name: 'Banshee', line: 'A motorbike. The fastest vehicle, but easy to wreck.', move: 'Jets', does: 'jump over other vehicles' },
    buggy: { name: 'Reaper', line: 'A muscle car. Quick and light.', move: 'Fire trail', does: 'burns tyres behind you' },
    truck: { name: 'Goliath', line: 'A heavy truck. Slow to speed up, but it grips well on oil.', move: 'Bumper', does: 'throws vehicles in the air' },
    tanker: { name: 'Juggernaut', line: 'A huge oil truck. Slow and hard to stop, but it has the most boost.', move: 'Oil slick', does: 'makes others slide' },
  },
  /** The other shape of the bike. */
  chopper: { name: 'Chopper', line: 'A long, loud motorbike. It drives just like the Banshee.' },

  parts: {
    bar: 'Ram bar', wedge: 'Wedge', plough: 'Plough', plates: 'Scrap plates', chains: 'Chains', saws: 'Saw blades', chopper: 'Chopper', black: 'Black chopper',
    flag: 'Torn flag', spikes: 'Spikes', claws: 'Claws', horns: 'Horns', skull: 'Skull',
  },

  /** The add-ons: what gets better with each of them, and what gets worse. */
  addons: {
    chained: { name: 'Tyre chains', gain: 'More grip on every road', cost: 'Lower top speed' },
    solid: { name: 'Solid tyres', gain: 'Never go flat, and wheels rarely come off', cost: 'Less grip' },
    soft: { name: 'Soft tyres', gain: 'Speeds up faster on dry roads', cost: 'Slides more on mud, snow and wet roads' },
    charger: { name: 'Quick charger', gain: 'Your special move is ready sooner', cost: 'Boost runs out sooner' },
    tank: { name: 'Big tank', gain: 'Boost lasts longer', cost: 'Your special move takes longer' },
    daredevil: { name: 'Daredevil engine', gain: 'Stunts give you more boost', cost: 'You lose all your boost in a wreck' },
    redline: { name: 'Red line engine', gain: 'You can boost a little longer on an empty tank', cost: 'Do it for too long and the engine cuts out' },
    ram: { name: 'Ram plate', gain: 'You hit others harder', cost: 'You speed up more slowly' },
    rack: { name: 'Bomb rack', gain: 'Two bombs instead of one', cost: 'Hits from the side and from behind hurt more' },
    wings: { name: 'Stunt wings', gain: 'Steer in the air and land more easily', cost: 'Hits throw you further' },
    magnet: { name: 'Magnet', gain: 'Pulls in pickups from further away', cost: 'Missiles can lock on from further away' },
    jack: { name: 'Repair kit', gain: 'Lost wheels and flat tyres are fixed sooner', cost: 'No bomb' },
  },
  /** The other special move of each vehicle, written like the usual ones in `vehicles`. */
  others: {
    jeep: { move: 'Twin rockets', does: 'slow down two vehicles ahead' },
    bike: { move: 'Glide', does: 'stay in the air for much longer' },
    buggy: { move: 'Fire ring', does: 'burns the tyres of everyone next to you' },
    truck: { move: 'Ground slam', does: 'pushes everyone around you away' },
    tanker: { move: 'Fire barrels', does: 'roll down the road and blow up' },
  },
  /** The screen for the add-ons. */
  rig: {
    slots: { tyres: 'Tyres', engine: 'Engine', body: 'Body', move: 'Special move', pit: 'Spare' },
    /** What is there without an add-on. */
    bare: { tyres: 'Normal tyres', engine: 'Normal engine', body: 'Nothing', pit: 'None' },
    bareSays: { tyres: 'Good grip and good speed', engine: 'The usual boost and special move', body: 'No extra weight', pit: 'You drive the whole race with what is fitted now' },
    fitted: 'Fitted',
    yours: 'Yours',
    free: 'Free',
    /** The truck has chains that never come off. */
    built: 'Built in',
    /** On an add-on that this player tries on. */
    buy: (price: string) => `Buy for ${price}`,
    seconds: (n: number) => `Ready every ${n} seconds`,
    noPickups: 'This game has no pickups, so it does nothing here',
    /** Under the spare for the pit lane. */
    pitHow: 'Drive through the pit lane to swap it in during the race',
    noPit: 'Only races have a pit lane',
    noHeist: 'Tanker Heist does not use add-ons',
    meters: { speed: 'Speed', pull: 'Acceleration', grip: 'Grip', boost: 'Boost', move: 'Special move', tough: 'Strength' },
    more: 'better',
    less: 'worse',
  },

  garage: {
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
    short: (money: string) => `Need ${money} more`,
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
    /** What comes after this race, and where. The same game again does not say its name. */
    match: (game: string | null, map: string) => `${game === null ? '' : `${game}, `}${map}`,
    /** How many people are in open matches. */
    online: (people: number) => (people === 1 ? 'One player is in a match now' : `${people} players are in matches now`),
    // What stands above the vehicles
    alone: 'Send this code to your friends, or find a match',
    botsFill: 'Bots take the empty places',
    serverBusy: 'The server is full. Your race starts when another race ends',
    canJumpIn: 'A race is on. Jump in now, or wait for the next one',
    /** For whoever is not in the race that is on. The first part is one of the three above it. */
    missed: (what: string) => `${what}. You join the next race`,
    theyRace: 'A race is on',
    watching: (names: string[]) => (names.length > 1 ? `${names.length} players are still watching` : `${names[0]} is still watching`),
    /** In a heist nobody drives what they have picked. */
    heistVehicles: 'This game does not use your own vehicle. Each team gets one tanker and four rocket jeeps',
    /** In a convoy a friend already has the vehicle that this player wanted. */
    youGet: (vehicle: string) => `Your vehicle is taken. You get the ${vehicle}`,
    friendHas: (friend: string, wanted: string, vehicle: string) => `${friend} already has the ${wanted}. You get the ${vehicle}`,
    linkCopied: 'Link copied',
    // The connection
    connecting: 'Connecting…',
    seeking: 'Finding a match…',
    reconnecting: 'Reconnecting…',
    newVersion: 'Updating the game…',
    serverFull: 'The server is full. Try again in a minute',
    partyRacing: 'Someone in your party is still racing',
    partyEnded: 'That party has ended',
    partyFull: 'That party is full',
    otherTab: 'You opened the game in another tab',
    noServer: 'Cannot reach the game server. Try again in a minute',
  },

  /** The box for the name, which also asks for the code of a party. */
  badge: {
    name: 'Your name',
    optional: 'Optional',
    code: 'Party code',
    fromFriend: 'From a friend',
    badCode: 'Use 3 to 12 letters or numbers',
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
    ziggy: 'Ziggy', dusty: 'Dusty', rusty: 'Rusty', skids: 'Skids', bigAl: 'Big Al', tank: 'Tank', roxy: 'Roxy',
    crow: 'Crow', marge: 'Marge', biscuit: 'Biscuit', turboTina: 'Turbo Tina', bonk: 'Bonk', wobble: 'Wobble', mudge: 'Mudge',
    sprocket: 'Sprocket', pickles: 'Pickles', granny: 'Granny', clutch: 'Clutch', pepper: 'Pepper', spud: 'Spud',
  },
  /** The two teams of an arena, and the four of Convoy and Tanker Heist. */
  teams: ['Blue', 'Purple'],
  crews: ['Yellow', 'Red', 'Blue', 'Purple'],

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
    /** Where the camera is, for a moment after somebody changes it. */
    views: { usual: 'Behind', far: 'Far behind', bonnet: 'Bonnet', bars: 'Handlebars', driver: 'First person', close: 'Close behind' },
    watching: (who: string) => `Watching ${who}`,
    watchNext: 'Press any key for the next driver',
    watchNextTouch: 'Tap for the next driver',
    toGo: (km: string) => `${km} km`,
    speed: 'km/h',
    metres: (m: number) => `${m} m`,
    // Words that jump up for a moment, for what this player did
    praise: { air: 'Big jump', slide: 'Nice slide', pass: 'Close pass', ram: 'Smash', bomb: 'Bomb hit', strike: 'Disaster hit', exit: 'Clean slide', landing: 'Clean landing' },
    /** The special move of this player has hit somebody. */
    hit: { missile: 'Missile hit', flip: 'You flipped them', fire: 'You burned their tyres', oil: 'They hit your oil', hop: '', rockets: 'Rocket hit', glide: '', ring: 'You burned their tyres', slam: 'You knocked them away', barrels: 'Barrel hit' },
    /** What people call the disaster of each map. */
    disaster: { rocks: 'Rockslide', logs: 'Falling trees', snow: 'Avalanche', lava: 'Lava rain' },
    disasterReady: (disaster: string) => `${disaster} ready`,
    disasterStarts: (disaster: string) => `${disaster}!`,
    goldenBoost: 'Full boost, extra fast',
    moveReady: 'Special move ready',
    // Something bad has happened to this player, or is about to
    lastLife: 'Last life!',
    tyresBurn: 'Tyres on fire!',
    tyresPopped: 'Tyres popped!',
    fireOut: 'Fire out!',
    oil: 'Oil!',
    /** The red line engine was pushed for too long. */
    stalled: 'Engine too hot!',
    /** An angry bot is after this player now. */
    revenge: (bot: string) => `${bot} wants revenge!`,
    missile: 'Missile',
  },

  /** What only some maps say. */
  signs: {
    /** Night Carnival. */
    carnival: { teeth: 'Watch out, the clown bites!', bite: 'The clown bit you!', bump: 'Boing!', corn: 'Popcorn!', wheel: 'The big wheel is rolling down the road!' },
    /** Storm Coast: before a fork, and when it is too late to leave the low road. */
    coast: { fork: 'Wave! Take the high road', road: 'Wave coming! Hold on' },
    /** Runaway Train. */
    train: { warn: 'Train!', train: 'Hit by the train!', hop: 'You jumped the train!', coal: 'Coal!', loose: 'The train is coming off the rails!' },
  },

  flags: {
    yourFlag: 'your flag',
    theirFlag: (team: string) => `the ${team.toLowerCase()} flag`,
    youHave: 'You have the flag. Take it to your base',
    took: (who: string, flag: string) => `${who} took ${flag}`,
    dropped: (who: string, flag: string) => `${who} dropped ${flag}`,
    sentHome: (who: string, flag: string) => `${who} returned ${flag}`,
    /** Nobody touched it for a while, so it went home by itself. */
    isHome: (flag: string) => `${flag[0].toUpperCase()}${flag.slice(1)} is back at its base`,
    youScored: 'You scored',
    scored: (who: string, team: string) => `${who} scored for ${team}`,
    // The heads of the results
    scores: 'Flags scored',
    sent: 'Flags returned',
  },
  hill: { held: 'Seconds in the ring' },
  /** The head of a column in the results of both games between two teams. */
  broken: 'Vehicles wrecked',

  infected: {
    youFirst: 'You are infected. Touch the others!',
    first: (who: string) => `${who} is infected. Stay away!`,
    everybody: 'Everyone is infected',
    youSurvived: (points: number) => `You survived! +${points} points`,
    survived: (people: number) => (people === 1 ? '1 player survived' : `${people} players survived`),
    /** Somebody infected has touched this player, or they fell into the lava or the lake. */
    caught: (by: string) => `${by} got you!`,
    /** Follows the line above while others are still healthy. */
    huntOthers: ' Now infect the others',
    theLava: 'The lava',
    theLake: 'The lake',
    youAreLast: 'You are the last healthy player',
    youInfected: (who: string, points: number) => `You infected ${who}. +${points} points`,
    oneLeft: (who: string) => `Only ${who} is still healthy`,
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

  /** What comes down late in some races: on the sign from the start on, while it comes down, and in big words when it begins. */
  weather: {
    name: { rain: 'Rain', snow: 'Snow' },
    lastLap: 'on the last lap',
    later: 'near the finish',
    slippery: 'Slippery road',
    now: { rain: 'Rain! The road gets slippery', snow: 'Snow! The road gets slippery' },
  },
  pit: {
    name: 'Pit lane',
    /** On the sign over the lane. */
    sign: 'PIT',
    left: (what: string) => `Left for ${what}`,
    right: (what: string) => `Right for ${what}`,
    fitting: (what: string) => `Fitting ${what}`,
    fitted: (what: string) => `${what} fitted`,
  },
  /** The rival of this player, and the price on the head of whoever has wrecked the most others. */
  hunt: {
    rival: 'Rival',
    wanted: 'Wanted',
    /** On the sign with the price, when it is this player. */
    onYou: 'You',
    beat: (who: string, money: string) => `Beat ${who} for ${money}`,
    youWanted: (money: string) => `You are wanted for ${money}!`,
    got: (money: string) => `Bounty: ${money}`,
    // On the results
    beaten: (money: string, who: string) => `${money} for beating ${who}`,
    bounties: (money: string) => `${money} in bounties`,
  },
  last: { left: (n: number) => `of ${n}` },

  convoy: { left: (metres: number) => `${metres} m left` },

  heist: {
    /** What this player has to do: in big words before the round, and in a few on the sign that stays. */
    orders: {
      drives: { order: 'You drive the tanker!\nFirst to the finish wins', sign: 'Get to the finish first!' },
      guards: { order: 'Protect your tanker!\nBlow up the others', sign: 'Protect your tanker' },
      hunts: { order: 'Blow up the other tankers!', sign: 'Blow up the other tankers' },
    },
    /** This player pushes the own tanker, or is in it while others push. */
    push: 'You are pushing your tanker!',
    pushed: 'Your team is pushing you!',
    /** A rocket that was meant for the tanker has hit a teammate. */
    youCaught: 'You blocked a rocket!',
    caughtFor: (who: string) => `${who} blocked a rocket for you`,
    lightsLeft: (n: number) => (n > 2 ? `${n - 1} checkpoints to go` : n > 1 ? '1 checkpoint to go' : 'Now go to the finish!'),
    missed: 'You missed a checkpoint. Turn round!',
    youMadeIt: 'You reached the finish!',
    yoursMadeIt: 'Your tanker reached the finish!',
    madeIt: (team: string) => `The ${team} tanker reached the finish!`,
    yoursGone: 'Your tanker blew up!',
    youBlewUp: (team: string) => `You blew up the ${team} tanker!`,
    gone: (team: string) => `The ${team} tanker blew up!`,
    youBurn: 'Your tanker is almost destroyed!',
    yoursBurns: 'Your tanker is almost destroyed!',
    youLead: 'You are in the lead!',
    yoursLeads: 'Your tanker is in the lead!',
    // Rockets that come for this player. The driver of a tanker can stop them.
    rocketOil: 'Rocket! Drop oil',
    rocketBoost: 'Rocket! Use boost',
    rocket: 'Rocket!',
    // The table after a round: who won it, why, and what comes next
    outOfTime: 'Out of time!',
    yourTeamWinsRound: 'Your team wins the round!',
    winsRound: (team: string) => `${team} wins the round!`,
    youFirst: 'You reached the finish first',
    first: (who: string) => `${who} reached the finish first`,
    late: (furthest: string) => `Out of time. ${furthest}`,
    allGone: (furthest: string) => `All four tankers blew up. ${furthest}`,
    yoursFurthest: 'Your tanker got furthest',
    furthest: (team: string) => `The ${team} tanker got furthest`,
    lastRound: 'That was the last round',
    youNext: 'Next: you drive the tanker!',
    next: (who: string) => `Next: ${who} drives your tanker`,
    roundsWon: 'Rounds won',
    rounds: (n: number) => (n === 1 ? '1 round' : `${n} rounds`),
    chip: (team: string, won: number) => `${team} ${won}`,
    yourTeamWins: 'Your team wins the match!',
    winsMatch: (team: string) => `${team} wins the match!`,
    /** Two teams have won as many rounds, so something else decides. */
    tieFurther: (a: number, b: number, team: string) => `Rounds are tied ${a} : ${b}. ${team} wins because its tankers got further`,
    tiePoints: (a: number, b: number, team: string) => `Rounds are tied ${a} : ${b}. ${team} wins with more points`,
  },

  results: {
    earned: (money: string) => `You earned ${money}`,
    /** What people did best. The name of one of them stands in front. */
    did: {
      air: (n: number) => `jumped ${n} m`,
      slide: (n: number) => `slid ${n} m`,
      ram: (n: number) => `rammed others ${times(n)}`,
      bomb: (n: number) => `hit others with a bomb ${times(n)}`,
      move: (n: number) => `hit others with a special move ${times(n)}`,
      lava: (n: number) => `fell into the lava ${times(n)}`,
      water: (n: number) => `fell into the water ${times(n)}`,
      thrown: (n: number) => `got thrown out ${times(n)}`,
    },
    startNow: 'Start now',
    ready: 'Ready',
    changeVehicle: 'Change vehicle',
    raceAgain: 'Race again',
    // What comes next, and when
    nextGame: 'Next game',
    nextIn: (what: string, seconds: number) => `${what} starts in ${seconds}`,
    isNext: (what: string) => `Next: ${what}`,
  },

  settings: {
    levels: {
      auto: { name: 'Auto', about: 'Picks the best graphics for this device' },
      low: { name: 'Low', about: 'For old phones' },
      medium: { name: 'Medium', about: 'For laptops, tablets and phones' },
      high: { name: 'High', about: 'For desktop computers' },
      ultra: { name: 'Ultra', about: 'For fast graphics cards' },
      extreme: { name: 'Extreme', about: 'For the fastest graphics cards' },
      custom: { name: 'Custom', about: 'You choose every option' },
    },
    autoNow: (about: string, level: string) => `${about}: ${level.toLowerCase()}`,
    changed: (level: string, n: number) => `${level} with ${n} ${n === 1 ? 'change' : 'changes'}`,
    startingFrom: (about: string, level: string) => `${about}, starting from ${level}`,
    /** Some graphics only change when the game loads again. During a race that waits. */
    loadsAgain: 'The game reloads when you close the settings',
    changesLater: 'Some changes only show once you are back at the start screen',
    controls: {
      go: 'Gas', brake: 'Brake', left: 'Left', right: 'Right', handbrake: 'Handbrake', boost: 'Boost', bomb: 'Drop a bomb', move: 'Special move', behind: 'Look behind', view: 'Change camera', reset: 'Back to the road',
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
    costs: ['Does not slow the game', 'Slows the game very little', 'Slows the game a bit', 'Slows the game a lot'],
    about: (about: string, cost: string) => `${about}. ${cost}.`,
    startedFrom: (level: string) => `All options are now set to ${level}. Change any you like`,
    showFps: { name: 'Show FPS', about: 'Shows how many frames per second you get, and how long the graphics card takes for each one' },
    options: {
      scale: { name: 'Resolution', choices: ['Auto', '50%', '75%', '100%', '125%', '150%', '200%'], about: 'How sharp the picture is. Above 100% also makes edges smoother' },
      adapt: { name: 'Lower resolution if slow', choices: SWITCH, about: 'Lowers the resolution when the game runs slowly' },
      fps: { name: 'Frames per second', choices: ['No limit', '30', '60'], about: 'The most frames per second. A lower limit saves battery and keeps a laptop cool' },
      upscale: { name: 'Sharp upscaling', choices: SWITCH, about: 'Makes the picture sharper when the resolution is low' },
      smooth: { name: 'Anti-aliasing (MSAA)', choices: ['Off', '2×', '4×', '8×'], about: 'Smooths jagged edges and keeps the picture sharp' },
      filter: { name: 'Anti-aliasing filter', choices: ['Off', 'FXAA', 'SMAA', 'TAA'], about: 'Another way to smooth jagged edges. FXAA is fast but soft. SMAA is sharper. TAA is smoothest, but fast things can leave a faint trail' },
      wide: { name: 'Field of view', choices: ['Narrow', 'Normal', 'Wide', 'Wider', 'Widest'], about: 'How much you see to the left and right. Wider feels faster' },
      textures: { name: 'Textures', choices: ['Lowest', 'Low', 'Medium', 'High', 'Ultra'], about: 'How much detail the ground and rocks have up close. Ultra takes longer to load' },
      sharp: { name: 'Anisotropic filtering', choices: ['Off', '2×', '4×', '8×', '16×'], about: 'Keeps the road sharp further away' },
      relief: { name: 'Deep ground and rock', choices: ['Off', 'Near', 'Full'], about: 'Makes stones and cracks in the ground look 3D' },
      view: { name: 'View distance', choices: ['Near', 'Medium', 'Far', 'Farthest'], about: 'How far away you can see plants and buildings' },
      land: { name: 'Plants and stones', choices: ['Few', 'Many', 'Most', 'Lush'], about: 'How many plants and stones there are, and how much dust. Lush adds thick grass' },
      tracks: { name: 'Tyre tracks', choices: ['Off', 'Short', 'Long'], about: 'Tyres leave marks on the ground. Short marks fade after 10 seconds' },
      cars: { name: 'Vehicle detail', choices: ['Low', 'Medium', 'High', 'Ultra'], about: 'How detailed the vehicles look, also from far away' },
      shadows: { name: 'Shadows', choices: ['Off', 'Low', 'Medium', 'High', 'Ultra', 'Extreme'], about: 'How sharp shadows are, and how far away you see them' },
      distant: { name: 'Far shadows', choices: SWITCH, about: 'Shows shadows up to 270 metres away' },
      soft: { name: 'Soft shadows', choices: SWITCH, about: 'Shadows get softer further from the object, as in real life' },
      fine: { name: 'Light quality', choices: ['Medium', 'High', 'Extreme'], about: 'How detailed shade, bounced light, light beams and puddles are' },
      corners: { name: 'Ambient occlusion', choices: ['Off', 'Low', 'Medium', 'High'], about: 'Adds soft shade in corners and under things' },
      dark: { name: 'Occlusion strength', choices: AMOUNT, about: 'How dark the shade in corners is' },
      around: { name: 'Occlusion reach', choices: ['Short', 'Normal', 'Long'], about: 'How far the shade in corners spreads' },
      bounce: { name: 'Bounced light', choices: STRENGTH, about: 'Lava and bright ground light up things near them' },
      beams: { name: 'Light beams', choices: ['Off', 'Simple', 'Full'], about: 'Shows rays of sunlight in the air. Full looks best, and needs shadows' },
      rays: { name: 'Beam strength', choices: AMOUNT, about: 'How bright the light beams are' },
      fire: { name: 'Light from fire', choices: STRENGTH, about: 'Fire and explosions light up things near them' },
      leaves: { name: 'Light through leaves', choices: STRENGTH, about: 'Leaves and grass glow when the sun is behind them' },
      shine: { name: 'Reflections on vehicles', choices: ['Low', 'Medium', 'High', 'Ultra'], about: 'How detailed the reflections on vehicles are' },
      paint: { name: 'Glossy paint', choices: SWITCH, about: 'Makes the paint shinier' },
      river: { name: 'Reflections in rivers', choices: SWITCH, about: 'Rivers reflect the land and the vehicles' },
      puddles: { name: 'Reflections in puddles', choices: SWITCH, about: 'Puddles and wet ground reflect what is around them' },
      glow: { name: 'Bloom', choices: STRENGTH, about: 'Lava, fire and the sun glow' },
      flare: { name: 'Lens flare', choices: STRENGTH, about: 'Spots of light when you look at the sun' },
      streaks: { name: 'Motion blur', choices: STRENGTH, about: 'Blurs the picture when you go fast. Turn it off if it makes you feel sick' },
      heat: { name: 'Hot air', choices: STRENGTH, about: 'The air shimmers above lava and hot sand' },
      blur: { name: 'Depth of field', choices: ['Off', 'Garage', 'Light', 'Strong'], about: 'Blurs things that are out of focus. Garage only works in the garage. Light and Strong also work in races' },
      fringe: { name: 'Chromatic aberration', choices: STRENGTH, about: 'Adds coloured edges near the sides of the picture. Turn it off for a sharper picture' },
      vignette: { name: 'Vignette', choices: STRENGTH, about: 'Makes the corners of the picture darker' },
      sharpen: { name: 'Sharpen', choices: STRENGTH, about: 'Makes small details stand out more' },
      grain: { name: 'Film grain', choices: STRENGTH, about: 'Adds fine noise, like an old film' },
      curve: { name: 'Tone mapping', choices: ['Neutral', 'ACES', 'AgX', 'Reinhard'], about: 'Changes how bright light looks. ACES has the most contrast. AgX is softer. Reinhard is the flattest' },
      bright: { name: 'Brightness', choices: STEPS, about: 'How bright the whole picture is' },
      contrast: { name: 'Contrast', choices: STEPS, about: 'How big the difference between light and dark is' },
      colours: { name: 'Colour strength', choices: STEPS, about: 'How strong the colours are' },
      mood: { name: 'Colour style', choices: ['Natural', 'Warm', 'Cool', 'Cinema', 'Black and white'], about: 'Changes the colours of the whole picture. Cinema has cold shadows and warm light' },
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
