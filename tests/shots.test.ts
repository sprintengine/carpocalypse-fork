import { existsSync, readdirSync } from 'node:fs';
import { expect, test } from 'vitest';
import { shuffled, sizeFor } from '../src/shots';

test('every picture comes once before any comes again, and never twice in a row', () => {
  for (let i = 0; i < 50; i++) {
    const order = shuffled(['a', 'b', 'c'], 'b');
    expect([...order].sort()).toEqual(['a', 'b', 'c']);
    expect(order[0]).not.toBe('b');
  }
  expect(shuffled(['a'], 'a')).toEqual(['a']);
});

test('a phone gets smaller pictures', () => {
  expect([sizeFor(1920, 1), sizeFor(1440, 2), sizeFor(844, 3)]).toEqual(['', '', '-small']);
});

test('every picture is there in both sizes', () => {
  const dir = 'src/assets/shots/';
  const large = readdirSync(dir).filter((f) => /^[a-z]+\.webp$/.test(f));
  // The game finds them by their names.
  for (const f of readdirSync(dir)) expect(f).toMatch(/^[a-z]+(-small)?\.webp$/);
  expect(large.length).toBeGreaterThan(5);
  for (const f of large) expect(existsSync(dir + f.replace('.', '-small.')), f).toBe(true);
});
