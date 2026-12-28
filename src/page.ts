import { TEXT } from './text.ts';

const SAFE: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

/** Puts the words of `text.ts` into the page, in place of names such as {{page.play}}. The build does this, so nobody ever sees the page without its words. */
export const filled = (html: string): string => html.replace(/\{\{([\w.]+)\}\}/g, (_, name: string) => {
  const words = name.split('.').reduce<unknown>((at, key) => (at as Record<string, unknown> | undefined)?.[key], TEXT);
  if (typeof words !== 'string') throw new Error(`index.html asks for ${name}, which text.ts does not have`);
  return words.replace(/[&<>"]/g, (c) => SAFE[c]);
});
