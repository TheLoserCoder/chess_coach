import type { EngineChoice } from './shared-engine';
import { withoutPlace, withPlace, type Place, type Places } from '../lib/place';
import type { KeptBranch } from '../lib/branches';
import type { Match } from '../lib/match';
import { createTree, type GameTree } from '../lib/tree';
import { readSetup, START_SETUP, type Setup } from '../lib/setup';
import { defaultLook, type Look, type OwnPieces } from './look';
import type { Preset } from './presets';
import type { SoundLook } from './sound';
import type { ThemeChoice } from './themes';
import { read, store } from './sync';

export interface Assists {
  bar: boolean;
  arrows: boolean;
  review: boolean;
  /** Arrows of the moves people play. */
  people: boolean;
  /** The engine's help on the player's own line inside a lesson. */
  branch: boolean;
}

export interface Settings extends SoundLook {
  orientation: 'white' | 'black';
  assists: Assists;
  engine: EngineChoice;
  /** Rating of the people Maia imitates. */
  rating: number;
  /** The side Maia plays, if any. */
  opponent: 'none' | 'white' | 'black';
  /** Maia avoids what the player already answers well. */
  awkward: boolean;
  /** The coach explains every move of the game with Maia. */
  coach: boolean;
  muted: boolean;
  /** Colours of the whole interface; the board has its own in `look`. */
  theme: ThemeChoice;
  look: Look;
  /** Sets of pieces the player loaded. */
  ownPieces: OwnPieces[];
  /** Boards and sounds the player saved under a name. */
  presets: Preset[];
}

export const allAssists: Assists = { bar: true, arrows: true, review: true, people: false, branch: true };

const defaults: Settings = {
  orientation: 'white',
  assists: allAssists,
  engine: 'auto',
  rating: 1100,
  opponent: 'none',
  awkward: false,
  coach: false,
  soundSet: 'wood',
  muted: false,
  sounds: {},
  volume: 100,
  theme: 'warm',
  look: defaultLook,
  ownPieces: [],
  presets: [],
};

export { store as save };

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
  return { ...defaults, ...stored, assists: { ...allAssists, ...stored?.assists }, look: { ...defaultLook, ...stored?.look } };
}

export const loadPlaces = (): Places => (read('places') as Places | null) ?? {};
export const loadPlace = (course: string, lesson: string): Place | undefined => loadPlaces()[course]?.[lesson];
export const savePlace = (course: string, lesson: string, step: string, spot: unknown) =>
  store('places', withPlace(loadPlaces(), course, lesson, { step, spot, time: Date.now() }));
export const forgetPlace = (course: string, lesson: string) => store('places', withoutPlace(loadPlaces(), course, lesson));

/** The game on the clock, also a finished one until the next begins. */
export function loadMatch(): Match | null {
  const match = read('match') as Match | null;
  return match?.tree?.nodes?.[match.tree.current] && match.left ? match : null;
}

/** Games played with Claude apart from the one on the screen. */
export function loadBranches(): KeptBranch[] {
  const stored = read('branches');
  return Array.isArray(stored) ? stored.filter(({ tree }) => tree?.nodes?.[tree.current]) : [];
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
  store('game', id);
  return id;
}

/** The game that stood on the board of «Игра» before another took its place. */
export interface Replaced {
  tree: GameTree;
  game: string;
  settings: Pick<Settings, 'opponent' | 'orientation' | 'coach'>;
}
let replaced: Replaced | undefined;

/** Puts another game on the board of «Игра». That screen then offers to bring the old one back. Returns the id of the new game. */
export function openGame(tree: GameTree): string {
  const old = loadTree();
  const { opponent, orientation, coach } = loadSettings();
  replaced = old.nodes[old.root].children.length ? { tree: old, game: loadGameId(), settings: { opponent, orientation, coach } } : undefined;
  store('tree', tree);
  return newGameId();
}
/** Tells about the old game once. */
export function takeReplaced(): Replaced | undefined {
  const old = replaced;
  replaced = undefined;
  return old;
}
