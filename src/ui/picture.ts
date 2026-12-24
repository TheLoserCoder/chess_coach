import { boardVariables, pieceVariables, type Look } from './look';

/** A card shows a square of about 24 pixels; twice as many keep it sharp on dense screens. */
const CELL = 56;
const SIZE = CELL * 8;

const images = new Map<string, Promise<HTMLImageElement>>();

function load(url: string): Promise<HTMLImageElement> {
  let image = images.get(url);
  if (!image) {
    image = new Promise((done, fail) => {
      const element = new Image();
      element.onload = () => done(element);
      element.onerror = () => fail(new Error(`Не загрузилась картинка ${url}`));
      element.src = url;
    });
    images.set(url, image);
  }
  return image;
}

/** The address inside `url("…")`, or nothing for `none`. */
const addressOf = (value: string) => /^url\("(.*)"\)$/.exec(value)?.[1];

async function draw(fen: string, orientation: 'white' | 'black', { board, pieces: set }: Look): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const context = canvas.getContext('2d')!;
  const { light, dark } = board;
  const texture = addressOf(boardVariables(board)['--texture']);
  const urls = pieceVariables(set);
  for (let i = 0; i < 64; i++) {
    const [x, y] = [i % 8, i >> 3];
    context.fillStyle = (x + y) % 2 ? dark : light;
    context.fillRect(x * CELL, y * CELL, CELL, CELL);
  }
  if (texture) {
    const image = await load(texture);
    context.globalCompositeOperation = 'hard-light';
    context.drawImage(image, 0, 0, SIZE, SIZE);
    context.globalCompositeOperation = 'source-over';
  }
  const pieces: Promise<[HTMLImageElement, number, number]>[] = [];
  fen.split(' ')[0].split('/').forEach((row, y) => {
    let x = 0;
    for (const char of row) {
      if (char >= '1' && char <= '8') {
        x += Number(char);
        continue;
      }
      const url = addressOf(urls[`--${char === char.toLowerCase() ? 'b' : 'w'}${char.toUpperCase()}`])!;
      const [left, top] = orientation === 'white' ? [x, y] : [7 - x, 7 - y];
      pieces.push(load(url).then((image) => [image, left * CELL, top * CELL]));
      x++;
    }
  });
  for (const [image, left, top] of await Promise.all(pieces)) context.drawImage(image, left, top, CELL, CELL);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done));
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
