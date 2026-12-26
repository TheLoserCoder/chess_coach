/** The twelve pieces of a set, named as in the variables of the styles. */
export const PIECE_KEYS = ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'] as const;
export type PieceKey = (typeof PIECE_KEYS)[number];

const COLORS = [['w', ['white', 'light', 'бел']], ['b', ['black', 'dark', 'черн']]] as const;
const ROLES = [
  ['K', ['king', 'корол']],
  ['Q', ['queen', 'ферз']],
  ['R', ['rook', 'castle', 'лад']],
  ['B', ['bishop', 'слон']],
  ['N', ['knight', 'horse', 'кон']],
  ['P', ['pawn', 'пеш']],
] as const;
const NAMES: Record<string, string> = { K: 'король', Q: 'ферзь', R: 'ладья', B: 'слон', N: 'конь', P: 'пешка' };

const word = <T extends string>(list: readonly (readonly [T, readonly string[]])[], text: string): T | undefined =>
  list.find(([, words]) => words.some((known) => text.includes(known)))?.[0];
/** Light and dark stand for white and black in the names of Wikimedia: `klt`, `kdt`. */
const colorLetter = (letter?: string) => (letter === 'w' || letter === 'l' ? 'w' : letter === 'b' || letter === 'd' ? 'b' : undefined);
const plain = (text: string) => text.normalize('NFC').toLowerCase().replaceAll('ё', 'е');

/** Two letters: the colour goes first (`wk`, `bb`) or last (`kw`). */
function pair(text: string): PieceKey | undefined {
  const [, color, role] = /^([wb])([kqrbnp])$/.exec(text) ?? [];
  if (color) return `${color}${role.toUpperCase()}` as PieceKey;
  const [, first, last] = /^([kqrbnp])([wbld])$/.exec(text) ?? [];
  return first ? (`${colorLetter(last)}${first.toUpperCase()}` as PieceKey) : undefined;
}

/** Which piece a picture shows, by its name: `wK.svg`, `black_queen.png`, `white/rook.png`, `Chess_klt45.svg`, `белый конь.png`. */
export function pieceOf(path: string): PieceKey | undefined {
  const parts = path.split('/');
  const file = parts.pop()!.replace(/\.[^.]*$/, '');
  const folder = plain(parts.pop() ?? '');
  const wiki = /(?:^|_)([kqrbnp][ld])t\d*$/i.exec(file)?.[1];
  if (wiki) return pair(wiki.toLowerCase());
  const name = plain(file);
  const tokens = plain(file.replace(/([a-zа-яё])([A-ZА-ЯЁ])/g, '$1 $2')).split(/[^a-zа-я]+/).filter(Boolean);
  const letters = tokens.filter((token) => token.length === 1);
  const color = word(COLORS, name);
  const role = word(ROLES, name);
  if (!color && !role) {
    const short = pair(letters.join('')) ?? tokens.map(pair).find(Boolean);
    if (short) return short;
  }
  const side = color ?? (role && letters.map(colorLetter).find(Boolean)) ?? word(COLORS, folder) ?? (folder.length === 1 ? colorLetter(folder) : undefined);
  const kind = role ?? letters.find((letter) => 'kqrbnp'.includes(letter))?.toUpperCase();
  return side && kind ? (`${side}${kind}` as PieceKey) : undefined;
}

export const nameOfPiece = (key: PieceKey) => {
  const feminine = key[1] === 'R' || key[1] === 'P';
  return `${key[0] === 'w' ? (feminine ? 'белая' : 'белый') : feminine ? 'чёрная' : 'чёрный'} ${NAMES[key[1]]}`;
};

export interface PieceFiles<T> {
  /** Name of the folder, empty when the files lie side by side. */
  name: string;
  files: Partial<Record<PieceKey, T>>;
  missing: PieceKey[];
}

/** Sorts pictures into sets, one for each folder; folders for White and Black belong together. The fullest set comes first. */
export function sortPieces<T>(files: { path: string; file: T }[]): PieceFiles<T>[] {
  const sets = new Map<string, Partial<Record<PieceKey, T>>>();
  for (const { path, file } of files) {
    const key = pieceOf(path);
    if (!key) continue;
    const folders = path.split('/').slice(0, -1);
    const last = plain(folders.at(-1) ?? '');
    if (/^([wb]|white|black|light|dark|бел[а-я]*|черн[а-я]*)$/.test(last)) folders.pop();
    const folder = folders.join('/');
    const set = sets.get(folder) ?? {};
    set[key] ??= file;
    sets.set(folder, set);
  }
  return [...sets]
    .map(([folder, set]) => ({ name: folder.split('/').at(-1) ?? '', files: set, missing: PIECE_KEYS.filter((key) => !set[key]) }))
    .sort((a, b) => a.missing.length - b.missing.length);
}
