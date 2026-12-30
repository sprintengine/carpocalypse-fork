import { BUTTON, type Make } from './pad';
import { TEXT } from './text';

/** Everything that somebody can do in a race, in the order of the settings. */
export const ACTIONS = ['go', 'brake', 'left', 'right', 'handbrake', 'boost', 'bomb', 'move', 'behind', 'view', 'reset', 'board'] as const;
export type Action = (typeof ACTIONS)[number];
type Of<T> = Record<Action, T>;
/** Every action has one key and one button of its own. */
export interface Bindings { keys: Of<string>; pad: Of<number> }

export const USUAL: Bindings = {
  keys: { go: 'KeyW', brake: 'KeyS', left: 'KeyA', right: 'KeyD', handbrake: 'Space', boost: 'Shift', bomb: 'KeyE', move: 'KeyQ', behind: 'KeyC', view: 'KeyF', reset: 'KeyR', board: 'Tab' },
  pad: { go: BUTTON.RT, brake: BUTTON.LT, left: BUTTON.LEFT, right: BUTTON.RIGHT, handbrake: BUTTON.B, boost: BUTTON.LB, bomb: BUTTON.A, move: BUTTON.X, behind: BUTTON.Y, view: BUTTON.RS, reset: BUTTON.DOWN, board: BUTTON.VIEW },
};
/** The buttons of a gamepad before December 28, 2026. The boost was beside the gas then, so one finger had to do both. */
const BEFORE: Of<number> = { ...USUAL.pad, handbrake: BUTTON.A, boost: BUTTON.RB, bomb: BUTTON.LB, behind: BUTTON.B, reset: BUTTON.Y };
/** What the browser keeps says which buttons were the usual ones when it was written. */
const SINCE = 2;
/** The actions that came later than the others. */
const NEW: Action[] = ['bomb', 'move', 'view', 'board'];
/** The arrows drive as well, unless somebody has given one of them to an action. */
const ARROWS: Partial<Record<string, Action>> = { ArrowUp: 'go', ArrowDown: 'brake', ArrowLeft: 'left', ArrowRight: 'right' };

/** Both Shift keys count as the same one. */
export const keyOf = (code: string): string => code.replace(/^Shift(Left|Right)$/, 'Shift');
/** What a key does. */
export const actionOf = (keys: Of<string>, code: string): Action | undefined =>
  ACTIONS.find((a) => keys[a] === keyOf(code)) ?? ARROWS[code];

/** Ctrl, Alt and the like are not here, because the browser would take the key that is pressed together with them. */
const KEYS = /^(Key[A-Z]|Digit\d|Numpad\w+|Arrow(Up|Down|Left|Right)|Shift|Space|Enter|Tab|Backspace|Insert|Delete|Home|End|Page(Up|Down)|Minus|Equal|Bracket(Left|Right)|Backslash|IntlBackslash|Semicolon|Quote|Backquote|Comma|Period|Slash)$/;
export const isKey = (key: unknown): boolean => typeof key === 'string' && KEYS.test(key);
/** Menu opens the settings, so it is not free. View turns the sound off, but only in the menus. */
export const isButton = (b: unknown): boolean => Number.isInteger(b) && (b as number) >= 0 && (b as number) <= BUTTON.RIGHT && b !== BUTTON.MENU;

/** Gives a key or a button to an action. Whatever had it before gets the old one, so nothing is ever left without. */
export function bind<T>(all: Of<T>, action: Action, to: T): Of<T> {
  const other = ACTIONS.find((a) => all[a] === to);
  return { ...all, ...(other && { [other]: all[action] }), [action]: to };
}

/** What the browser is to keep. */
export const kept = (all: Bindings): string => JSON.stringify({ ...all, since: SINCE });
/** What the browser has kept. A set in which something is broken, or is there twice, counts as if nobody had changed it. */
export function bindingsFrom(text: string | null): Bindings {
  let all: Partial<Record<keyof Bindings | 'since', unknown>> | null = null;
  try {
    all = JSON.parse(text ?? 'null');
  } catch {
    // Somebody or something has damaged it.
  }
  const mend = <T>(set: unknown, usual: Of<T>, spare: T[], good: (v: unknown) => boolean): Of<T> => {
    const from = (set ?? {}) as Partial<Of<T>>;
    // An older version of the game may not have known every action. The usual key of a new one may have another job by now.
    const full: Partial<Of<T>> = Object.fromEntries(ACTIONS.filter((a) => from[a] !== undefined).map((a) => [a, from[a]]));
    for (const a of ACTIONS) {
      const free = (k: T): boolean => !Object.values(full).includes(k);
      full[a] ??= NEW.includes(a) ? [usual[a], ...spare].find(free) ?? usual[a] : usual[a];
    }
    const values = Object.values(full);
    return values.every(good) && new Set(values).size === values.length ? (full as Of<T>) : { ...usual };
  };
  const pad = (all?.pad ?? {}) as Partial<Of<number>>;
  // Whoever only changed keys has the old buttons in there as well, without ever having picked them.
  const old = all?.since !== SINCE && ACTIONS.every((a) => pad[a] === undefined || pad[a] === BEFORE[a]);
  return { keys: mend(all?.keys, USUAL.keys, ['KeyE', 'KeyQ', 'KeyF', 'KeyX', 'KeyV', 'KeyZ'], isKey), pad: mend(old ? null : pad, USUAL.pad, Object.values(BUTTON).filter(isButton), isButton) };
}

const SIGNS: Record<string, string> = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', PageUp: TEXT.settings.keys.pageUp, PageDown: TEXT.settings.keys.pageDown, Minus: '-', Equal: '=', BracketLeft: '[',
  BracketRight: ']', Backslash: '\\', IntlBackslash: '<', Semicolon: ';', Quote: "'", Backquote: '`', Comma: ',', Period: '.', Slash: '/',
};
/** What is printed on a key. `layout` knows the letters of a keyboard that is not an English one, in browsers that tell. */
export const keyName = (key: string, layout?: ReadonlyMap<string, string>): string =>
  layout?.get(key)?.toUpperCase() ?? SIGNS[key] ?? key.replace(/^(Key|Digit)/, '').replace(/^Numpad(.*)/, (_, k: string) => TEXT.settings.keys.numpad(k));
/** Every key that does something: its own one, and the arrow that does the same. */
export function keyNames(keys: Of<string>, action: Action, layout?: ReadonlyMap<string, string>): string[] {
  const arrow = Object.keys(ARROWS).find((k) => k !== keys[action] && actionOf(keys, k) === action);
  return [keys[action], ...(arrow ? [arrow] : [])].map((k) => keyName(k, layout));
}

const CROSS = ['↑', '↓', '←', '→'];
const PRINT: Record<Make, string[]> = {
  xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', ...CROSS],
  sony: ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3', ...CROSS],
  nintendo: ['B', 'A', 'Y', 'X', 'L', 'R', 'ZL', 'ZR', '-', '+', 'LS', 'RS', ...CROSS],
};
export const buttonName = (button: number, make: Make): string => PRINT[make][button];
