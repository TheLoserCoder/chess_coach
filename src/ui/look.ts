import { createContext } from 'react';
import { PIECE_KEYS } from '../lib/piece-files';
import type { BoardArrow } from './Arrows';

export type Texture = 'none' | 'walnut' | 'rosewood' | 'oak' | 'marble' | 'granite' | 'leather' | 'linen';
export type ReadyPieces =
  | 'classic' | 'merida' | 'modern' | 'wood' | 'chessnut' | 'celtic' | 'fantasy' | 'spatial'
  | 'papercut' | 'rhosgfx' | 'firi' | 'pirouetti' | 'mpchess' | 'totoy' | 'kiwen-suwi' | 'pixel';
/** A ready set or one the player loaded. */
export type PieceSet = ReadyPieces | OwnPieces['id'];

/** The pictures of a loaded set are in the database of the trainer. */
export interface OwnPieces {
  id: `own-${string}`;
  name: string;
}

export interface BoardLook {
  light: string;
  dark: string;
  /** Colour of the last move. */
  last: string;
  texture: Texture;
}

export interface ArrowLook {
  /** Over the pieces or under them. */
  over: boolean;
  digits: boolean;
  /** Both in percent; 100 is the usual width of the shaft. */
  width: number;
  opacity: number;
  colors: Record<BoardArrow['tone'], string>;
}

export interface Look {
  board: BoardLook;
  /** The player's own colours: they stay here while another board is tried on. */
  own: BoardLook | null;
  pieces: PieceSet;
  arrows: ArrowLook;
}

export const BOARDS: [string, BoardLook][] = [
  ['Тёплая', { light: '#ecdcbf', dark: '#a9704f', last: '#ffb020', texture: 'none' }],
  ['Орех и клён', { light: '#e8d5ae', dark: '#8f6242', last: '#ffb020', texture: 'walnut' }],
  ['Палисандр', { light: '#e6c39c', dark: '#87401f', last: '#ffc23d', texture: 'rosewood' }],
  ['Дуб', { light: '#dcc296', dark: '#9c7547', last: '#ffb020', texture: 'oak' }],
  ['Мрамор', { light: '#ece8e0', dark: '#8a9196', last: '#f0a830', texture: 'marble' }],
  ['Зелёный мрамор', { light: '#ebe9dc', dark: '#5f8268', last: '#f5d020', texture: 'marble' }],
  ['Гранит', { light: '#c9c5bf', dark: '#77757a', last: '#f0a830', texture: 'granite' }],
  ['Кожа', { light: '#dcb98a', dark: '#7d4a2b', last: '#ffc23d', texture: 'leather' }],
  ['Лён', { light: '#e9dfca', dark: '#8d9a83', last: '#f0b030', texture: 'linen' }],
  ['Зелёная', { light: '#eeeed2', dark: '#769656', last: '#f5d90a', texture: 'none' }],
  ['Синяя', { light: '#dfe6ec', dark: '#7a9ab5', last: '#ffd02a', texture: 'none' }],
  ['Лиловая', { light: '#ebe3f3', dark: '#927db3', last: '#f5b830', texture: 'none' }],
  ['Графит', { light: '#a9adb3', dark: '#6a7079', last: '#f0a830', texture: 'none' }],
];

export const TEXTURES: [Texture, string][] = [
  ['none', 'Гладкая'],
  ['walnut', 'Орех'],
  ['rosewood', 'Палисандр'],
  ['oak', 'Дуб'],
  ['marble', 'Мрамор'],
  ['granite', 'Гранит'],
  ['leather', 'Кожа'],
  ['linen', 'Лён'],
];

export const PIECES: [ReadyPieces, string][] = [
  ['classic', 'Обычные'],
  ['merida', 'Мерида'],
  ['modern', 'Объёмные'],
  ['wood', 'Дерево'],
  ['chessnut', 'Каштан'],
  ['celtic', 'Кельтские'],
  ['fantasy', 'Фэнтези'],
  ['spatial', 'Космос'],
  ['papercut', 'Бумага'],
  ['rhosgfx', 'Мультяшные'],
  ['firi', 'Серебро и золото'],
  ['pirouetti', 'Тени'],
  ['mpchess', 'Книжные'],
  ['totoy', 'Угловатые'],
  ['kiwen-suwi', 'Забавные'],
  ['pixel', 'Пиксели'],
];

export const isOwn = (set: PieceSet): set is OwnPieces['id'] => set.startsWith('own-');

export const defaultArrows: ArrowLook = {
  over: true,
  digits: true,
  width: 100,
  opacity: 62,
  colors: { good: '#2f7d32', other: '#2c5d8f', bad: '#b3261e', people: '#7a3f9c', text: '#0a8f9c' },
};

export const defaultLook: Look = { board: BOARDS[0][1], own: null, pieces: 'classic', arrows: defaultArrows };

/** What the arrows cannot take from a variable of the styles: their shape and place. */
export const ArrowContext = createContext(defaultArrows);

export const sameBoard = (a: BoardLook, b: BoardLook) =>
  a.light === b.light && a.dark === b.dark && a.last === b.last && a.texture === b.texture;

const files = import.meta.glob<string>('../pieces/*/*.svg', { eager: true, import: 'default', query: '?no-inline' });
const pictures = import.meta.glob<string>('../textures/*.webp', { eager: true, import: 'default', query: '?url' });

type Variables = Record<`--${string}`, string>;

export function boardVariables({ light, dark, last, texture }: BoardLook): Variables {
  const picture = pictures[`../textures/${texture}.webp`];
  return { '--light': light, '--dark': dark, '--last': last, '--texture': picture ? `url("${picture}")` : 'none' };
}

/** One variable per piece, such as --wK; styles.css puts them on the pieces. */
export function pieceVariables(set: PieceSet): Variables {
  if (isOwn(set)) return Object.fromEntries(PIECE_KEYS.map((key) => [`--${key}`, `url("/api/pieces/${set}/${key}")`]));
  const known = PIECES.some(([id]) => id === set) ? set : 'classic';
  const variables: Variables = {};
  for (const [path, url] of Object.entries(files)) {
    const [folder, file] = path.split('/').slice(-2);
    if (folder === known) variables[`--${file.replace('.svg', '')}`] = `url("${url}")`;
  }
  return variables;
}

const arrowVariables = ({ colors, opacity }: ArrowLook): Variables => ({
  ...Object.fromEntries(Object.entries(colors).map(([tone, color]) => [`--arrow-${tone}`, color])),
  '--arrow-opacity': String(opacity / 100),
});

let shown = defaultLook;
const listeners = new Set<() => void>();
/** The look on the screen now, for what is drawn outside the styles. */
export const shownLook = () => shown;
export const onLook = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Every board on every screen takes its colours and pieces from the root element. */
export function applyLook(look: Look): void {
  for (const [name, value] of Object.entries({ ...boardVariables(look.board), ...pieceVariables(look.pieces), ...arrowVariables(look.arrows) })) {
    document.documentElement.style.setProperty(name, value);
  }
  shown = look;
  listeners.forEach((listener) => listener());
}
