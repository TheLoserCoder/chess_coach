import { createTree, type GameTree } from '../lib/tree';
import type { EngineKind } from '../lib/engine';

export interface Assists {
  bar: boolean;
  arrows: boolean;
  lines: boolean;
  review: boolean;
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
}

export const allAssists: Assists = { bar: true, arrows: true, lines: true, review: true, people: true };
export const noAssists: Assists = { bar: false, arrows: false, lines: false, review: false, people: false };

const defaults: Settings = { orientation: 'white', assists: allAssists, engine: 'auto', rating: 1100, opponent: 'none' };

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

export function save(key: 'tree' | 'settings', value: unknown): void {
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

export function loadSettings(): Settings {
  const stored = read('settings') as Partial<Settings> | null;
  return { ...defaults, ...stored, assists: { ...allAssists, ...stored?.assists } };
}
