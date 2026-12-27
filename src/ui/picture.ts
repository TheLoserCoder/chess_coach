import type { PictureLook, PictureReply, PictureRequest } from '../lib/picture-worker';
import { boardVariables, pieceVariables, type Look } from './look';

/** A card shows a square of about 24 pixels; twice as many keep it sharp on dense screens. */
const CELL = 56;
const SIZE = CELL * 8;

function load(url: string): Promise<HTMLImageElement> {
  return new Promise((done, fail) => {
    const element = new Image();
    element.onload = () => done(element);
    element.onerror = () => fail(new Error(`Не загрузилась картинка ${url}`));
    element.src = url;
  });
}

/** The address inside `url("…")`, or nothing for `none`. */
const addressOf = (value: string) => /^url\("(.*)"\)$/.exec(value)?.[1];

/** An image in the size it is drawn in. The worker cannot read SVG itself. */
async function bitmap(url: string, size: number): Promise<ImageBitmap> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  canvas.getContext('2d', { willReadFrequently: true })!.drawImage(await load(url), 0, 0, size, size);
  return createImageBitmap(canvas);
}

let worker: Worker | undefined;
let sent = '';
let last = 0;
const waiting = new Map<number, (blob?: Blob) => void>();

/** The worker keeps the images of one look, so they are drawn and sent once. */
async function prepare(look: Look): Promise<Worker> {
  if (!worker) {
    worker = new Worker(new URL('../lib/picture-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<PictureReply>) => {
      waiting.get(data.id)?.(data.blob);
      waiting.delete(data.id);
    };
    worker.onerror = () => {
      // The drawn boards simply stay; the next picture tries again.
      waiting.forEach((done) => done());
      waiting.clear();
      worker = undefined;
      sent = '';
    };
  }
  const own = worker;
  if (sent === lookOf(look)) return own;
  const texture = addressOf(boardVariables(look.board)['--texture']);
  const urls = pieceVariables(look.pieces);
  const pieces = await Promise.all([...'KQRBNPkqrbnp'].map(async (letter) =>
    [letter, await bitmap(addressOf(urls[`--${letter === letter.toLowerCase() ? 'b' : 'w'}${letter.toUpperCase()}`])!, CELL)] as const));
  const images: PictureLook = { light: look.board.light, dark: look.board.dark, texture: texture && (await bitmap(texture, SIZE)) || undefined, pieces: Object.fromEntries(pieces) };
  own.postMessage({ id: 0, cell: CELL, look: images } satisfies PictureRequest, [...pieces.map(([, image]) => image), ...(images.texture ? [images.texture] : [])]);
  sent = lookOf(look);
  return own;
}

/** One at a time: see `makePicture`. */
async function draw(fen: string, orientation: 'white' | 'black', look: Look): Promise<string> {
  const own = await prepare(look);
  const board: PictureRequest['board'] = [];
  fen.split(' ')[0].split('/').forEach((row, y) => {
    let x = 0;
    for (const char of row) {
      if (char >= '1' && char <= '8') x += Number(char);
      else {
        const [left, top] = orientation === 'white' ? [x, y] : [7 - x, 7 - y];
        board.push({ letter: char, x: left, y: top });
        x++;
      }
    }
  });
  const blob = await new Promise<Blob | undefined>((done) => {
    const id = ++last;
    waiting.set(id, done);
    own.postMessage({ id, cell: CELL, board } satisfies PictureRequest);
  });
  if (!blob) throw new Error('Картинка доски не получилась');
  const url = URL.createObjectURL(blob);
  // Decoded beforehand, the picture takes the place of the drawn board without a blink.
  const picture = new Image();
  picture.src = url;
  await picture.decode();
  return url;
}

/** Pictures of one look; those of the look before are of no use any more. */
let ready = new Map<string, string>();
let ofLook = '';
const lookOf = ({ board, pieces }: Look) => [board.light, board.dark, board.texture, pieces].join(' ');
const nameOf = (fen: string, orientation: string) => `${fen.split(' ')[0]} ${orientation}`;

/** The picture of a position if it has been drawn in this look already. */
export const readyPicture = (fen: string, orientation: 'white' | 'black', look: Look) =>
  lookOf(look) === ofLook ? ready.get(nameOf(fen, orientation)) : undefined;

let drawing: Promise<unknown> = Promise.resolve();

/** Draws a position once; the picture is kept until the look changes or the window closes. */
export async function makePicture(fen: string, orientation: 'white' | 'black', look: Look): Promise<void> {
  if (lookOf(look) !== ofLook) {
    ready.forEach((url) => URL.revokeObjectURL(url));
    ready = new Map();
    ofLook = lookOf(look);
  }
  const place = ready;
  const name = nameOf(fen, orientation);
  if (place.has(name)) return;
  // One at a time, each in a frame of its own: a page full of new cards must not freeze.
  const turn = drawing.then(() => new Promise(requestAnimationFrame)).then(() => (place === ready && !place.has(name) ? draw(fen, orientation, look) : undefined));
  drawing = turn.catch(() => undefined);
  const url = await turn;
  if (!url) return;
  // Meanwhile the look may have changed, or the same position may have been drawn for another card.
  if (place !== ready || place.has(name)) URL.revokeObjectURL(url);
  else place.set(name, url);
}
