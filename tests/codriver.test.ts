import { expect, test } from 'vitest';
import { arrow, words } from '../src/codriver';
import { trackOf } from '../src/sim/maps';
import { notesOf, type Note } from '../src/sim/notes';

const note = (n: Partial<Note>): Note => ({ from: 0, to: 40, side: 1, speed: 3, turn: 1, tightens: false, slick: null, ...n });

test('the notes tell left from right, and hairpins from fast bends', () => {
  const track = trackOf('turini');
  const notes = notesOf(track);
  notes.forEach((n, i) => i && expect(n.from).toBeGreaterThanOrEqual(notes[i - 1].from));
  for (const n of notes.filter((n) => n.side)) {
    const [a, b] = [track.sampleAt(track.main, n.from), track.sampleAt(track.main, n.from + (n.to - n.from) / 2)];
    // Whatever lies to the right of somebody who looks along (tx, tz) is at (-tz, tx).
    expect(Math.sign((b.x - a.x) * -a.tz + (b.z - a.z) * a.tx), `${n.from}`).toBe(n.side);
  }
  const hairpins = notes.filter((n) => n.side && n.speed === 0);
  expect(hairpins.length).toBeGreaterThan(10);
  for (const n of hairpins) expect(n.turn).toBeGreaterThan(2);
  // A bend with ice in it has a warning.
  expect(notes.some((n) => n.slick === 'ice')).toBe(true);
});

test('the jump at the crest is in the notes', () => {
  expect(notesOf(trackOf('vargasen')).some((n) => n.side === 0 && n.from < 2262 && n.to > 2262)).toBe(true);
});

test('a note says what is special about the bend', () => {
  expect(words(note({}))).toBe('');
  expect(words(note({ speed: 0, slick: 'ice' }))).toBe('Hairpin, Ice');
  expect(words(note({ side: 0 }))).toBe('Jump');
  expect(words(note({ slick: 'something', tightens: true }))).toBe('Slippery, Tightens');
  expect(arrow(note({ side: -1 }))).not.toBe(arrow(note({ side: 1 })));
  expect(arrow(note({ side: 0 }))).not.toContain('NaN');
});
