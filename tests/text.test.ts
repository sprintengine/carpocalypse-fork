import { globSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { filled } from '../src/page';
import { CHOICES, KNOBS } from '../src/render/level';
import { MODES } from '../src/sim/maps';
import { TEXT } from '../src/text';

const page = readFileSync('index.html', 'utf8');

it('fills in all the words of the page', () => {
  const html = filled(page);
  expect(html).not.toContain('{{');
  expect(html).toContain(`>${TEXT.page.pick}</h2>`);
  expect(() => filled('{{page.nothing}}')).toThrow('page.nothing');
});

it('has no words in the page itself', () => {
  const body = page.replace(/\{\{[\w.]+\}\}/g, '');
  const shown = [...body.matchAll(/>([^<>]*[a-z]{2}[^<>]*)</gi), ...body.matchAll(/(?:aria-label|placeholder|title|alt)="([^"]+)"/g)].map((m) => m[1]);
  expect(shown).toEqual([]);
});

it('has a word for every choice of every graphics option', () => {
  for (const knob of KNOBS) expect(TEXT.graphics.options[knob].choices.length, knob).toBe(CHOICES[knob].length);
});

// People read it on the loading screen, which may be there for three seconds only.
it('says in a few words how to win each game', () => {
  for (const mode of MODES) {
    const { name, line } = TEXT.games[mode];
    expect(name, mode).not.toBe('');
    expect(line.split(' ').length, mode).toBeGreaterThan(4);
    expect(line.split(' ').length, mode).toBeLessThan(20);
    expect(line, mode).not.toMatch(/\b(kill|dead|die|death)/i);
  }
});

// Text belongs into `text.ts`, where all of it can be read in one go. This finds sentences and labels that somebody has put elsewhere.
it('keeps the words of the game in one file', () => {
  const found: string[] = [];
  for (const file of globSync('src/*.ts')) {
    if (/(text|yardhud|drifthud)\.ts$/.test(file)) continue;
    readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      if (/^\s*(\/\/|\/?\*)/.test(line)) return;
      for (const [, words] of line.matchAll(/['`]([A-Z][a-z]+[ ,!][^'`]*|[A-Z][a-z]+ \$\{[^'`]*)['`]/g)) found.push(`${file}:${i + 1} ${words}`);
      for (const [, words] of line.matchAll(/(?:textContent|ariaLabel|placeholder|innerText|title) = ['`]([^'`$]*[a-z]{2}[^'`]*)['`]/g)) found.push(`${file}:${i + 1} ${words}`);
    });
  }
  expect(found).toEqual([]);
});
