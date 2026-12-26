import type { Choice } from './net/ballot';
import { WORDS } from './modes';
import { MAPS, type MapId } from './sim/maps';
import type { MapData, Skulls } from './sim/maps/map';

/** The pictures of the maps, by the name of their file. A map without one gets a plain card. */
const FILES = import.meta.glob<string>('./assets/maps/*.webp', { eager: true, query: '?url', import: 'default' });
const pictureOf = (id: MapId): string => FILES[`./assets/maps/${id}.webp`] ?? '';

/** How hard a map is, for people who cannot see its skulls. */
const HARD: Record<Skulls, string> = { 1: 'easy', 2: 'medium', 3: 'hard' };
const SKULL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1 19 3 23 9 22 15 18 17.5V23H15.2V19.5H13.2V23H10.8V19.5H8.8V23H6V17.5L2 15 1 9 5 3ZM4.5 9 6 14 10.5 13.5V11.5ZM19.5 9 13.5 11.5V13.5L18 14ZM12 14.5 10.5 17.5H13.5Z" /></svg>';

export const piece = (tag: string, text: string): HTMLElement => {
  const e = document.createElement(tag);
  e.textContent = text;
  return e;
};

/** Puts the picture of a map behind a button. */
export function paint(b: HTMLElement, id: MapId | null): void {
  const url = id && pictureOf(id);
  b.style.backgroundImage = url ? `url("${url}")` : '';
}

/** A button with the picture of a map, a bold word and whatever comes under it. */
export function card(id: MapId | null, title: string, ...under: HTMLElement[]): HTMLButtonElement {
  const b = document.createElement('button');
  b.className = 'card';
  paint(b, id);
  b.append(piece('b', title), ...under);
  return b;
}

/** A map to pick, with the skulls that say how hard it is. */
export function mapCard(id: MapId): HTMLButtonElement {
  const { name, skulls }: MapData = MAPS[id];
  const b = card(id, name);
  if (skulls) {
    b.ariaLabel = `${name}, ${HARD[skulls]}`;
    const row = document.createElement('i');
    row.innerHTML = SKULL.repeat(skulls);
    b.append(row);
  }
  return b;
}

/** A game on a map, such as the vote offers it. */
export const choiceCard = ({ mode, map }: Choice): HTMLButtonElement => card(map, WORDS[mode].name, piece('span', MAPS[map].name));
