import type { EngineKind } from '../lib/engine';
import { createTree, type GameTree } from '../lib/tree';
import { readSetup, START_SETUP, type Setup } from '../lib/setup';
import type { SoundSet } from './sound';

export interface Assists {
  bar: boolean;
  arrows: boolean;
  review: boolean;
  /** Arrows of the moves people play. */
  people: boolean;
}

export interface Settings {
  orientation: 'white' | 'black';
  assists: Assists;
  engine: EngineKind | 'auto';
  /** Rating of the people Maia imitates. */
  rating: number;
  /** The side Maia plays, if any. */
  opponent: 'none' | 'white' | 'black';
  /** Maia avoids what the player already answers well. */
  awkward: boolean;
  soundSet: SoundSet;
  muted: boolean;
}

export const allAssists: Assists = { bar: true, arrows: true, review: true, people: false };

const defaults: Settings = {
  orientation: 'white',
  assists: allAssists,
  engine: 'auto',
  rating: 1100,
  opponent: 'none',
  awkward: false,
  soundSet: 'wood',
  muted: false,
};

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

export function save(key: 'tree' | 'settings' | 'game' | 'nick' | 'sandbox', value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The game still works without saving, for example in a private window.
  }
}

export function loadTree(): GameTree {
  const tree = read('tree') as GameTree | null;
  const valid = tree?.nodes?.[tree.root] && tree.nodes[tree.current] && Number.isInteger(tree.nextId);
  return valid ? tree : createTree();
}

export function loadSandbox(): Setup {
  const stored = read('sandbox') as Partial<Setup> | null;
  return stored?.pieces && readSetup(`${stored.pieces} ${stored.turn}`) ? { ...START_SETUP, ...stored } : START_SETUP;
}

export function loadSettings(): Settings {
  const stored = read('settings') as Partial<Settings> | null;
  return { ...defaults, ...stored, assists: { ...allAssists, ...stored?.assists } };
}

export function loadNick(): string {
  const stored = read('nick');
  return typeof stored === 'string' ? stored : '';
}

/** Id under which the analyst stores the current game against Maia. */
export function loadGameId(): string {
  const stored = read('game');
  return typeof stored === 'string' ? stored : newGameId();
}

// crypto.randomUUID is missing on a phone that opens the trainer over plain http.
export const makeId = (): string => `maia-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function newGameId(): string {
  const id = makeId();
  save('game', id);
  return id;
}
