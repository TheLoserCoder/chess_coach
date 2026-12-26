import type { CSSProperties } from 'react';
import { boardVariables, pieceVariables, type BoardLook, type PieceSet } from './look';

/** Three by three squares with two pieces: enough to tell one board from another. */
export function Thumb({ board, pieces }: { board?: BoardLook; pieces?: PieceSet }) {
  return (
    <span className="thumb cg-wrap" aria-hidden="true" style={{ ...(board && boardVariables(board)), ...(pieces && pieceVariables(pieces)) } as CSSProperties}>
      <piece className="king black" />
      <piece className="knight white" />
    </span>
  );
}
