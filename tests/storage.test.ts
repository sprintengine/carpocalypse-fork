import { expect, test } from 'vitest';
import { shelf } from '../src/storage';

/** A browser that has kept something, and that may have no room for more. */
const browser = (full: boolean, kept = new Map([['name', 'Marge']])): Storage => ({
  getItem: (k: string) => kept.get(k) ?? null, removeItem: (k: string) => void kept.delete(k),
  setItem: (k: string, v: string) => {
    if (full) throw new Error('full');
    kept.set(k, v);
  },
}) as Storage;

test('a browser that keeps things is used as it is, and nothing is left behind', () => {
  const kept = new Map<string, string>();
  const real = browser(false, kept);
  expect(shelf(() => real)).toBe(real);
  expect(kept.size).toBe(0);
});

test('a browser that refuses or has nothing still remembers until the page closes', () => {
  const refuses = (): Storage => {
    throw new Error('denied');
  };
  for (const find of [refuses, () => null]) {
    const s = shelf(find);
    expect(s.getItem('map')).toBeNull();
    s.setItem('map', 'jungle');
    expect(s.getItem('map')).toBe('jungle');
    s.removeItem('map');
    expect(s.getItem('map')).toBeNull();
  }
});

test('a full browser still knows what it kept earlier', () => {
  const s = shelf(() => browser(true));
  expect(s.getItem('name')).toBe('Marge');
  s.setItem('name', 'Skids');
  expect(s.getItem('name')).toBe('Skids');
  s.removeItem('name');
  expect(s.getItem('name')).toBeNull();
});
