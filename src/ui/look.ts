import marble from '../textures/marble.webp';
import wood from '../textures/wood.webp';

export type Texture = 'none' | 'wood' | 'marble';
export type PieceSet = 'classic' | 'merida' | 'modern' | 'wood';

export interface BoardLook {
  light: string;
  dark: string;
  /** Colour of the last move. */
  last: string;
  texture: Texture;
}

export interface Look {
  board: BoardLook;
  /** The player's own colours: they stay here while another board is tried on. */
  own: BoardLook | null;
  pieces: PieceSet;
}

export const BOARDS: [string, BoardLook][] = [
  ['Тёплая', { light: '#ecdcbf', dark: '#a9704f', last: '#ffb020', texture: 'none' }],
  ['Орех', { light: '#e3c08f', dark: '#96603a', last: '#ffb020', texture: 'wood' }],
  ['Зелёная', { light: '#eeeed2', dark: '#769656', last: '#f5d90a', texture: 'none' }],
  ['Синяя', { light: '#dfe6ec', dark: '#7a9ab5', last: '#ffd02a', texture: 'none' }],
  ['Мрамор', { light: '#ebe8e2', dark: '#8b9296', last: '#f0a830', texture: 'marble' }],
  ['Лиловая', { light: '#ebe3f3', dark: '#927db3', last: '#f5b830', texture: 'none' }],
  ['Графит', { light: '#a9adb3', dark: '#6a7079', last: '#f0a830', texture: 'none' }],
];

export const PIECES: [PieceSet, string][] = [
  ['classic', 'Обычные'],
  ['merida', 'Мерида'],
  ['modern', 'Объёмные'],
  ['wood', 'Дерево'],
];

export const defaultLook: Look = { board: BOARDS[0][1], own: null, pieces: 'classic' };

export const sameBoard = (a: BoardLook, b: BoardLook) =>
  a.light === b.light && a.dark === b.dark && a.last === b.last && a.texture === b.texture;

const files = import.meta.glob<string>('../pieces/*/*.svg', { eager: true, import: 'default', query: '?url' });
const textures: Record<Texture, string> = { none: 'none', wood: `url("${wood}")`, marble: `url("${marble}")` };

type Variables = Record<`--${string}`, string>;

export const boardVariables = ({ light, dark, last, texture }: BoardLook): Variables => ({
  '--light': light,
  '--dark': dark,
  '--last': last,
  '--texture': textures[texture] ?? 'none',
});

/** One variable per piece, such as --wK; styles.css puts them on the pieces. */
export function pieceVariables(set: PieceSet): Variables {
  const known = PIECES.some(([id]) => id === set) ? set : 'classic';
  const variables: Variables = {};
  for (const [path, url] of Object.entries(files)) {
    const [folder, file] = path.split('/').slice(-2);
    if (folder === known) variables[`--${file.replace('.svg', '')}`] = `url("${url}")`;
  }
  return variables;
}

/** Every board on every screen takes its colours and pieces from the root element. */
export function applyLook(look: Look): void {
  for (const [name, value] of Object.entries({ ...boardVariables(look.board), ...pieceVariables(look.pieces) })) {
    document.documentElement.style.setProperty(name, value);
  }
}
