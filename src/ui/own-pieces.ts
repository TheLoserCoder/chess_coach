import { PIECE_KEYS, sortPieces, type PieceFiles, type PieceKey } from '../lib/piece-files';
import { unzip } from '../lib/zip';
import { api } from './api';
import type { OwnPieces } from './look';

const TYPES: Record<string, string> = {
  svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', avif: 'image/avif',
};
const typeOf = (path: string) => TYPES[path.split('.').pop()!.toLowerCase()];
/** Folders and files that macOS adds to its archives. */
const isPicture = (path: string) => !!typeOf(path) && !/(^|\/)(__MACOSX|\._)/.test(path);

/** A square of the largest board is about 125 pixels wide, twice as many on a dense screen. */
const SIZE = 256;
const MAX_SVG = 250_000;

/** Pieces among the chosen files; an archive is looked through as well. */
export async function findPieces(files: File[]): Promise<PieceFiles<Blob>[]> {
  const found: { path: string; file: Blob }[] = [];
  for (const file of files) {
    if (/\.zip$/i.test(file.name)) {
      const folder = file.name.replace(/\.zip$/i, '');
      for (const { path, file: data } of await unzip(file, isPicture)) found.push({ path: `${folder}/${path}`, file: new Blob([data], { type: typeOf(path) }) });
    } else if (isPicture(file.name)) {
      found.push({ path: file.name, file: new Blob([file], { type: typeOf(file.name) }) });
    }
  }
  return sortPieces(found);
}

async function picture(file: Blob, key: PieceKey): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = URL.createObjectURL(file);
  try {
    await image.decode();
  } catch {
    throw new Error(`Картинка ${key} не открывается.`);
  }
  return image;
}

/** A square drawing goes as it is and stays sharp at any size. */
async function isSquareDrawing(file: Blob): Promise<boolean> {
  if (file.type !== TYPES.svg || file.size > MAX_SVG) return false;
  const root = new DOMParser().parseFromString(await file.text(), TYPES.svg as DOMParserSupportedType).documentElement;
  const box = root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
  if (box?.length !== 4 || Math.abs(box[2] / box[3] - 1) > 0.01) return false;
  const [width, height] = [root.getAttribute('width'), root.getAttribute('height')];
  return width === height;
}

const toUrl = (blob: Blob) =>
  new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(blob);
  });

/** Stores a full set in the trainer, where every device finds it. */
export async function savePieces(files: Partial<Record<PieceKey, Blob>>, name: string): Promise<OwnPieces> {
  const images = Object.fromEntries(await Promise.all(PIECE_KEYS.map(async (key) => [key, await picture(files[key]!, key)] as const))) as Record<PieceKey, HTMLImageElement>;
  // One scale for the whole set, so that pictures cut to the edge keep a pawn smaller than a king.
  const largest = Math.max(...Object.values(images).map((image) => Math.max(image.naturalWidth, image.naturalHeight)));
  const ready = await Promise.all(
    PIECE_KEYS.map(async (key) => {
      const [file, image] = [files[key]!, images[key]];
      if (await isSquareDrawing(file)) return [key, await toUrl(file)];
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = SIZE;
      const [width, height] = [(image.naturalWidth / largest) * SIZE, (image.naturalHeight / largest) * SIZE];
      canvas.getContext('2d')!.drawImage(image, (SIZE - width) / 2, SIZE - height, width, height);
      const drawn = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/webp', 0.92));
      if (!drawn) throw new Error(`Картинка ${key} не открывается.`);
      return [key, await toUrl(drawn)];
    }),
  );
  Object.values(images).forEach((image) => URL.revokeObjectURL(image.src));
  const { id } = await api.savePieces(Object.fromEntries(ready));
  return { id, name };
}
