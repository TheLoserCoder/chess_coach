import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { Dests, Key } from '@lichess-org/chessground/types';
import { Chess } from 'chess.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Arrows, type BoardArrow, type BoardMark } from './Arrows';
import { play } from './sound';
import { useOnBoard } from './tutor/store';
import { legalDests, needsPromotion, type MoveInput } from '../lib/tree';

interface Props {
  fen: string;
  lastMove?: [string, string];
  check: boolean;
  orientation: 'white' | 'black';
  arrows?: BoardArrow[];
  /** Coloured squares. */
  marks?: BoardMark[];
  /** Square of the piece to move, for the first hint. */
  marked?: string;
  onMove: (move: MoveInput) => void;
  /** Shows the position without letting anyone move. */
  locked?: boolean;
  /** The player is to move: the board gets a bright frame. */
  turn?: boolean;
}

const pieces = [
  ['q', 'queen', 'Ферзь'],
  ['n', 'knight', 'Конь'],
  ['r', 'rook', 'Ладья'],
  ['b', 'bishop', 'Слон'],
] as const;

export function Board({ fen, lastMove, check, orientation, arrows = [], marks, marked, onMove, locked = false, turn = false }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const drawn = useOnBoard(fen, lastMove?.join(''), orientation);
  const color = fen.split(' ')[1] === 'w' ? 'white' : 'black';
  const dests = useMemo(() => legalDests(fen) as Dests, [fen]);

  const handleMove = useRef<(from: string, to: string) => void>(() => {});
  handleMove.current = (from, to) => {
    if (needsPromotion(fen, from, to)) setPromotion({ from, to });
    else onMove({ from, to });
  };

  useEffect(() => {
    api.current = Chessground(host.current!, {
      animation: { duration: 180 },
      movable: { free: false, events: { after: (from, to) => handleMove.current(from, to) } },
      premovable: { enabled: false },
      highlight: { lastMove: true, check: true },
    });
    return () => api.current?.destroy();
  }, []);

  const [from, to] = lastMove ?? [];
  const highlight = { custom: new Map(from && to ? [[from as Key, 'moved-from'], [to as Key, 'moved-to']] : []) };
  const sync = () =>
    api.current?.set({
      fen,
      orientation,
      turnColor: color,
      check,
      highlight,
      lastMove: from && to ? [from as Key, to as Key] : undefined,
      movable: { color: locked ? undefined : color, dests },
      draggable: { enabled: !locked },
      selectable: { enabled: !locked },
    });

  useEffect(() => {
    setPromotion(null);
    sync();
  }, [fen, orientation, check, from, to, dests, locked]);

  useEffect(() => {
    api.current?.setAutoShapes(marked ? [{ orig: marked as Key, brush: 'green' }] : []);
  }, [marked]);

  const occupied = useMemo(
    () => new Set(new Chess(fen).board().flatMap((row) => row.flatMap((piece) => (piece ? [piece.square as string] : [])))),
    [fen],
  );

  // The board itself says nothing about a move it refuses, so the pointer is followed here.
  const grabbed = useRef<string | null>(null);
  const keyAt = (event: React.PointerEvent) => api.current?.getKeyAtDomPos([event.clientX, event.clientY]);
  const refuse = (from: string, to?: string) => {
    if (to && to !== from && !dests.get(from as Key)?.includes(to as Key)) play('illegal');
  };
  const press = (event: React.PointerEvent) => {
    if (locked || promotion || event.button !== 0) return;
    const at = keyAt(event);
    const selected = api.current?.state.selected;
    const piece = at && api.current?.state.pieces.get(at);
    grabbed.current = piece ? at : null;
    // A click on another own piece only selects that piece.
    if (selected && piece?.color !== color) {
      grabbed.current = null;
      refuse(selected, at);
    }
  };
  const release = (event: React.PointerEvent) => {
    if (grabbed.current) refuse(grabbed.current, keyAt(event));
    grabbed.current = null;
  };

  const choose = (piece?: string) => {
    const move = promotion;
    setPromotion(null);
    if (move && piece) onMove({ ...move, promotion: piece });
    else sync();
  };

  return (
    <div className={`board${turn ? ' my-turn' : ''}`}>
      <div ref={host} className="cg-host" onPointerDownCapture={press} onPointerUp={release} />
      <Arrows arrows={[...arrows, ...drawn.arrows]} marks={[...(marks ?? []), ...drawn.marks]} orientation={orientation} occupied={occupied} />
      {promotion && (
        <div className="promotion" role="dialog" aria-label="Превращение пешки" onClick={() => choose()}>
          <div className="promotion-row">
            {pieces.map(([letter, role, name], i) => (
              <button
                key={letter}
                className="piece-button"
                autoFocus={i === 0}
                aria-label={name}
                onClick={(event) => {
                  event.stopPropagation();
                  choose(letter);
                }}
              >
                <span className="cg-wrap">
                  <piece className={`${role} ${color}`} />
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

declare module 'react' {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      piece: Attributes & HTMLAttributes<HTMLElement>;
    }
  }
}
