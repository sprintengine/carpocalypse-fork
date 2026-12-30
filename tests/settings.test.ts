import { expect, test } from 'vitest';
import { ACTIONS, actionOf, bind, bindingsFrom, buttonName, isButton, isKey, kept, keyNames, USUAL } from '../src/bindings';
import { BUTTON, Pad } from '../src/pad';
import { gainOf, USUAL as VOLUME, volumeFrom } from '../src/volume';

const { keys, pad } = USUAL;

test('the usual keys are the letters, the arrows and both Shift keys', () => {
  const does = (codes: string): unknown[] => codes.split(' ').map((c) => actionOf(keys, c));
  expect(does('KeyW KeyS KeyA KeyD')).toEqual(['go', 'brake', 'left', 'right']);
  expect(does('ArrowUp ArrowDown ArrowLeft ArrowRight')).toEqual(['go', 'brake', 'left', 'right']);
  expect(does('Space ShiftLeft ShiftRight KeyC KeyR KeyQ KeyT')).toEqual(['handbrake', 'boost', 'boost', 'behind', 'reset', 'move', undefined]);
});

test('a new key takes over from the old one, and the arrow stays', () => {
  const now = bind(keys, 'go', 'KeyI');
  expect(actionOf(now, 'KeyI')).toBe('go');
  expect(actionOf(now, 'KeyW')).toBeUndefined();
  expect(actionOf(now, 'ArrowUp')).toBe('go');
  expect(keyNames(now, 'go')).toEqual(['I', '↑']);
});

test('a key that is in use changes places, so every action keeps one', () => {
  const now = bind(keys, 'boost', 'KeyW');
  expect([now.boost, now.go]).toEqual(['KeyW', 'Shift']);
  expect(new Set(Object.values(now)).size).toBe(ACTIONS.length);
  expect(bind(keys, 'go', 'KeyW')).toEqual(keys);
  const buttons = bind(pad, 'handbrake', BUTTON.RT);
  expect([buttons.handbrake, buttons.go]).toEqual([BUTTON.RT, BUTTON.B]);
});

test('an arrow can get a job of its own', () => {
  const now = bind(keys, 'behind', 'ArrowDown');
  expect(actionOf(now, 'ArrowDown')).toBe('behind');
  expect(actionOf(now, 'KeyS')).toBe('brake');
  expect(keyNames(now, 'brake')).toEqual(['S']);
  expect(keyNames(bind(keys, 'go', 'ArrowUp'), 'go')).toEqual(['↑']);
});

test('keys and buttons with another job cannot be picked', () => {
  for (const key of ['Escape', 'ControlLeft', 'MetaLeft', 'AltLeft', 'F5', 'CapsLock', '', 7]) expect(isKey(key)).toBe(false);
  for (const button of [BUTTON.MENU, 16, -1, 1.5, '5']) expect(isButton(button)).toBe(false);
  expect(Object.values(keys).every(isKey) && Object.values(pad).every(isButton)).toBe(true);
});

test('what was changed comes back', () => {
  const mine = { keys: bind(keys, 'go', 'KeyI'), pad: bind(pad, 'boost', BUTTON.X) };
  expect(bindingsFrom(JSON.stringify(mine))).toEqual(mine);
});

test('broken controls fall back to the usual ones', () => {
  for (const kept of [null, '', '{oops', 'null', '7', '[]', '{"keys":5}', '{"keys":{"go":"Escape"}}', '{"keys":{"go":"KeyS"}}', '{"pad":{"go":9}}', '{"pad":{"go":"7"}}']) {
    expect(bindingsFrom(kept)).toEqual(USUAL);
  }
  // The other half is still good, and so are actions that an older version did not know.
  expect(bindingsFrom('{"keys":{"go":"KeyI"},"pad":{"go":99}}')).toEqual({ keys: { ...keys, go: 'KeyI' }, pad });
});

test('the usual buttons can all be reached with the gas down', () => {
  const names = (make: 'xbox' | 'sony'): string[] => ACTIONS.map((a) => buttonName(pad[a], make));
  expect(ACTIONS.join(' ')).toBe('go brake left right handbrake boost bomb move behind view reset board');
  expect(names('sony')).toEqual(['R2', 'L2', '←', '→', '○', 'L1', '✕', '□', '△', 'R3', '↓', 'Create']);
  expect(names('xbox')).toEqual(['RT', 'LT', '←', '→', 'B', 'LB', 'A', 'X', 'Y', 'RS', '↓', 'View']);
});

test('whoever never picked a button gets the new ones, and everybody else keeps their own', () => {
  const { bomb: _, move: _m, view: _v, board: _b, ...first } = { ...pad, handbrake: BUTTON.A, boost: BUTTON.RB, behind: BUTTON.B, reset: BUTTON.Y };
  const old = { ...first, bomb: BUTTON.LB, move: BUTTON.X, view: BUTTON.RS, board: BUTTON.VIEW };
  const mine = bind(keys, 'go', 'KeyI');
  for (const set of [first, { ...old, board: undefined }]) expect(bindingsFrom(JSON.stringify({ keys: mine, pad: set }))).toEqual({ keys: mine, pad });
  const own = bind(old, 'boost', BUTTON.X);
  expect(bindingsFrom(JSON.stringify({ keys, pad: own })).pad).toEqual(own);
  // Somebody may want the old ones back.
  expect(bindingsFrom(kept({ keys, pad: old })).pad).toEqual(old);
});

test('the list of everybody is on Tab, and gets another key where somebody uses Tab for something else', () => {
  const { board: _, ...before } = keys;
  expect(bindingsFrom(JSON.stringify({ keys: before })).keys.board).toBe('Tab');
  const mine = bindingsFrom(JSON.stringify({ keys: { ...before, boost: 'Tab' } })).keys;
  expect(mine.boost).toBe('Tab');
  expect(new Set(Object.values(mine)).size).toBe(ACTIONS.length);
});

test('buttons have the names that are on the gamepad', () => {
  expect((['xbox', 'sony', 'nintendo'] as const).map((make) => buttonName(BUTTON.RB, make))).toEqual(['RB', 'R1', 'R']);
});

test('the volume comes back, and broken values fall back', () => {
  expect(['0', '40', '100'].map(volumeFrom)).toEqual([0, 40, 100]);
  for (const kept of [null, '', ' ', 'loud', '-1', '101', 'NaN', 'Infinity']) expect(volumeFrom(kept)).toBe(VOLUME);
  expect([gainOf(0), gainOf(100)]).toEqual([0, 1]);
});

test('a button that was used up counts again only after it was let go', () => {
  const p = new Pad();
  const poll = (down: boolean): void => p.poll([{ id: '', index: 0, connected: true, axes: [0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down && i === BUTTON.B, touched: false, value: down && i === BUTTON.B ? 1 : 0 })) }], 0);
  poll(false);
  poll(true);
  p.spend();
  expect([p.hits.size, p.value(BUTTON.B)]).toEqual([0, 0]);
  poll(true);
  expect(p.value(BUTTON.B)).toBe(0);
  poll(false);
  poll(true);
  expect(p.value(BUTTON.B)).toBe(1);
});
