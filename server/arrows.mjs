// Whether the arrows of a picture make sense on its board.
import { Chess } from 'chess.js';

/** Can this piece go there on an empty board? What stands in between is left out: an arrow may show an aim or a pin. */
function reaches({ type, color }, from, to) {
  const across = Math.abs(to.charCodeAt(0) - from.charCodeAt(0));
  const up = (Number(to[1]) - Number(from[1])) * (color === 'w' ? 1 : -1);
  const far = Math.abs(up);
  if (type === 'n') return across * far === 2;
  if (type === 'k') return Math.max(across, far) === 1 || castles({ type, color }, from, to);
  if (type === 'p') return (up === 1 && across <= 1) || (up === 2 && across === 0 && from[1] === (color === 'w' ? '2' : '7'));
  return (type !== 'r' && across === far) || (type !== 'b' && (across === 0 || far === 0));
}

const castles = ({ type, color }, from, to) =>
  type === 'k' && from === (color === 'w' ? 'e1' : 'e8') && to[1] === from[1] && (to[0] === 'g' || to[0] === 'c');

/**
 * Arrows that no piece can follow. A piece starts from its own square or from the end of another arrow of the same
 * picture, so a plan of several moves needs all of them drawn. After castling the rook starts from its new square.
 */
export function lostArrows(fen, shapes, played) {
  const board = new Chess(fen, { skipValidation: true });
  const men = new Map();
  const put = (square, man) => {
    const there = men.get(square) ?? [];
    if (there.some((one) => one.type === man.type && one.color === man.color)) return false;
    men.set(square, [...there, man]);
    return true;
  };
  for (const square of board.board().flat()) if (square) put(square.square, square);
  const arrows = shapes.filter((shape) => shape.to && shape.from + shape.to !== played?.slice(0, 4));
  for (let moved = true; moved; ) {
    moved = false;
    for (const { from, to } of arrows)
      for (const man of men.get(from) ?? []) {
        if (!reaches(man, from, to)) continue;
        if (put(to, man)) moved = true;
        if (castles(man, from, to) && put((to[0] === 'g' ? 'f' : 'd') + to[1], { type: 'r', color: man.color })) moved = true;
      }
  }
  return arrows.filter(({ from, to }) => !(men.get(from) ?? []).some((man) => reaches(man, from, to))).map(({ from, to }) => from + to);
}
