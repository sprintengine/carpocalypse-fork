import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { PAUSE, PRESSES, presses } from '../src/secret';

test('the seventh press in a row opens the rally, and then it takes seven more', () => {
  const press = presses();
  const opened = Array.from({ length: PRESSES * 2 }, (_, i) => press(i * 200));
  expect(PRESSES).toBe(7);
  expect(opened.flatMap((open, i) => (open ? [i + 1] : []))).toEqual([7, 14]);
});

test('a long pause begins the count again', () => {
  const press = presses();
  for (let i = 0; i < PRESSES - 1; i++) expect(press(i * 200)).toBe(false);
  const later = (PRESSES - 2) * 200 + PAUSE + 1;
  for (let i = 0; i < PRESSES - 1; i++) expect(press(later + i * 200)).toBe(false);
  expect(press(later + (PRESSES - 1) * 200)).toBe(true);
});

test('the landing page does not mention the rally', () => {
  const page = readFileSync('index.html', 'utf8');
  const home = page.slice(page.indexOf('<div id="home">'), page.indexOf('<div id="pick">'));
  expect(home).toContain('id="play"');
  expect(home).not.toMatch(/rally/i);
});
