import type { Mode } from './sim/maps';

/** What each game is called, and what it is about in a few words. The picker and the vote show a game as soon as a map names it. */
export const WORDS: Record<Mode, { name: string; line: string }> = {
  race: { name: 'Race', line: 'Twenty start, and the first one home wins.' },
  flags: { name: 'Capture the flag', line: 'Two teams. Bring their flag to your base.' },
  hill: { name: 'King of the Hill', line: 'Two teams, one ring. Keep them out of it.' },
  infected: { name: 'Infected', line: 'One of you has it. Do not get touched.' },
  last: { name: 'Last One Rolling', line: 'Whoever is last blows up. Again and again.' },
  hardcore: { name: 'Hardcore', line: 'One spare wheel. After that you are out.' },
  convoy: { name: 'Convoy', line: 'Four teams of five. All five have to get there.' },
  heist: { name: 'Tanker Heist', line: 'One drives a tanker. Nine Jeeps with rockets hunt it.' },
  test: { name: 'Test yard', line: '' },
};
