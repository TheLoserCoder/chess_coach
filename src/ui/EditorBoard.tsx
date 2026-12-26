import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import { read as readFen } from '@lichess-org/chessground/fen';
import type { FEN, Key, Piece } from '@lichess-org/chessground/types';
import { useEffect, useMemo, useRef } from 'react';
import { Arrows } from './Arrows';
import { useDrawn, useTutor } from './tutor/store';

export type Tool = Piece | 'erase' | null;

interface Props {
  pieces: string;
  orientation: 'white' | 'black';
  /** What a click on a square does: puts the piece, clears the square or, without a tool, nothing. */
  tool: Tool;
  onChange: (pieces: string) => void;
  /** Gives the board to the palette, which drags new pieces onto it. */
  onReady: (api: Api) => void;
}

/** A board without rules: any piece goes to any square, and off the board it disappears. */
export function EditorBoard({ pieces, orientation, tool, onChange, onReady }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  // Without a legal position there is nothing the teacher could have drawn on.
  const drawn = useDrawn(useTutor((state) => state.fen));
  const occupied = useMemo(() => new Set([...readFen(pieces as FEN).keys()] as string[]), [pieces]);
  const change = useRef(onChange);
  change.current = onChange;

  useEffect(() => {
    const board = Chessground(host.current!, {
      fen: pieces,
      animation: { duration: 120 },
      movable: { free: true, color: 'both' },
      premovable: { enabled: false },
      draggable: { deleteOnDropOff: true, showGhost: false },
      highlight: { lastMove: false, check: false },
      events: { change: () => change.current(board.getFen()) },
    });
    api.current = board;
    onReady(board);
    return () => board.destroy();
    // The board lives as long as the component; later changes come through the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    api.current?.set({ orientation, draggable: { enabled: !tool }, selectable: { enabled: !tool } });
  }, [orientation, tool]);
  useEffect(() => {
    if (api.current?.getFen() !== pieces) api.current?.set({ fen: pieces });
  }, [pieces]);

  const click = (event: React.PointerEvent) => {
    if (!tool) return;
    const square = api.current?.getKeyAtDomPos([event.clientX, event.clientY]) as Key | undefined;
    if (!square) return;
    const there = api.current!.state.pieces.get(square);
    const same = tool !== 'erase' && there?.role === tool.role && there.color === tool.color;
    api.current!.setPieces(new Map([[square, tool === 'erase' || same ? undefined : tool]]));
    change.current(api.current!.getFen());
  };

  return (
    <div className="board" onPointerDown={click}>
      <div ref={host} className="cg-host" />
      <Arrows {...drawn} orientation={orientation} occupied={occupied} />
    </div>
  );
}
