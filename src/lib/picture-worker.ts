/** Draws small boards away from the page: with a busy video card one of them can take a quarter of a second. */
export interface PictureLook {
  light: string;
  dark: string;
  texture?: ImageBitmap;
  /** By letters as in a FEN. */
  pieces: Record<string, ImageBitmap>;
}
export interface PictureRequest {
  id: number;
  /** Comes once, before the first picture in it. */
  look?: PictureLook;
  /** Pieces by the squares of the picture, from the left upper corner. */
  board?: { letter: string; x: number; y: number }[];
  cell: number;
}
export interface PictureReply { id: number; blob?: Blob }

const post = (reply: PictureReply) => (self as unknown as Worker).postMessage(reply);
let look: PictureLook;

self.onmessage = async ({ data }: MessageEvent<PictureRequest>) => {
  if (data.look) look = data.look;
  if (!data.board) return;
  try {
    const { cell } = data;
    const canvas = new OffscreenCanvas(cell * 8, cell * 8);
    // The result is read back, so the video card would only add the way there and back.
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    for (let i = 0; i < 64; i++) {
      const [x, y] = [i % 8, i >> 3];
      context.fillStyle = (x + y) % 2 ? look.dark : look.light;
      context.fillRect(x * cell, y * cell, cell, cell);
    }
    if (look.texture) {
      context.globalCompositeOperation = 'hard-light';
      context.drawImage(look.texture, 0, 0);
      context.globalCompositeOperation = 'source-over';
    }
    for (const { letter, x, y } of data.board) context.drawImage(look.pieces[letter], x * cell, y * cell);
    post({ id: data.id, blob: await canvas.convertToBlob() });
  } catch {
    post({ id: data.id });
  }
};
