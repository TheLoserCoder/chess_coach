import { useEffect, useReducer, useSyncExternalStore } from 'react';
import { onLook, shownLook } from './look';
import { MiniBoard } from './MiniBoard';
import { makePicture, readyPicture } from './picture';

/** While the colours are being tried on, the board is drawn by the styles; the picture is made when they settle. */
const SETTLE = 200;

/** A position for long lists: one ready picture instead of thirty pieces. Until it is ready the usual small board stands in. */
export function BoardPicture({ fen, orientation }: { fen: string; orientation: 'white' | 'black' }) {
  const look = useSyncExternalStore(onLook, shownLook);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const url = readyPicture(fen, orientation, look);
  useEffect(() => {
    if (url) return;
    let current = true;
    const timer = setTimeout(() => {
      // Without a picture the drawn board simply stays.
      makePicture(fen, orientation, look).then(() => current && redraw(), () => undefined);
    }, SETTLE);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [url, fen, orientation, look]);
  return url ? <img className="mini" src={url} alt="" draggable={false} /> : <MiniBoard fen={fen} orientation={orientation} />;
}
