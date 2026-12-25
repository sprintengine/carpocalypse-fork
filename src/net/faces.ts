/** The pictures that people can pick for themselves. `src/faces.ts` draws them. */
export const FACES = ['wolf', 'skull', 'cat', 'robot', 'croc', 'bull', 'ghost', 'shark', 'pilot', 'frog', 'fox', 'panda'] as const;
export type Face = (typeof FACES)[number];
export const isFace = (f: unknown): f is Face => FACES.includes(f as Face);
