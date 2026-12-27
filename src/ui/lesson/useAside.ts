import { useEffect, useMemo, useState } from 'react';
import { createHistory } from '../../lib/history';
import { joinLines, type Line } from '../../lib/line';
import { createReader, type Reader, type TextMove } from '../../lib/notation';
import { createTree, currentNode, playMove, START_FEN, type MoveInput } from '../../lib/tree';
import type { CourseMove } from '../../lib/course';
import type { BoardArrow, BoardMark } from '../Arrows';
import { sound, squares, type Frame } from './frame';
import type { Pointer } from './MoveText';

/** Moves away from the position of the lesson. */
interface Away {
  start: string;
  moves: CourseMove[];
  at: number;
  /** The player made a move on the board; otherwise it is a move from the text. */
  own: boolean;
}

export const same = (a: string, b: string) => a.split(' ').slice(0, 4).join(' ') === b.split(' ').slice(0, 4).join(' ');

/**
 * Lets the player leave the position of the lesson, by a move from the text or by an own one, and brings
 * the lesson back as soon as its position is on the board again. `jump` opens a position of the step's own line.
 */
export function useAside(frame: Frame, here: string, jump?: (fen: string) => boolean) {
  const [away, setAway] = useState<Away | null>(null);
  const [target, setTarget] = useState<{ move?: TextMove; square?: string } | null>(null);
  const { settings } = frame;
  const last = away?.moves[away.at - 1];
  const fen = away ? last?.fen ?? away.start : here;

  const open = (next: Away) => {
    setTarget(null);
    const position = next.moves[next.at - 1]?.fen ?? next.start;
    setAway(same(position, here) ? null : next);
  };
  const pointer: Pointer = {
    point: setTarget,
    play: (move) => {
      sound(move);
      if (jump?.(move.fen)) setAway(null);
      else open({ start: move.before, moves: [move], at: 1, own: false });
    },
  };
  const onMove = (input: MoveInput) => {
    const played = playMove(createTree(fen), input);
    if (!played) return;
    const node = currentNode(played);
    const move = { ...node.move!, fen: node.fen };
    sound(move);
    const made = away ? away.moves.slice(0, away.at) : [];
    open({ start: away?.start ?? here, moves: [...made, move], at: made.length + 1, own: true });
  };
  const step = (by: number) => {
    if (!away) return;
    const at = away.at + by;
    if (at < 0 || (at === 0 && away.own)) setAway(null);
    else if (at <= away.moves.length) open({ ...away, at });
  };

  const arrows: BoardArrow[] = target?.move ? [{ uci: target.move.uci, tone: 'text', main: true }] : [];
  const marks: BoardMark[] = target?.square ? [{ square: target.square, tone: 'text' }] : [];
  return {
    away,
    /** The moves away from the lesson, for `story.game`. */
    line: away ? { start: away.start, moves: away.moves.map((move) => move.uci), at: away.at } : undefined,
    fen,
    pointer,
    /** On an own line the engine helps, if it is asked to. It judges the last move from the position before it. */
    helpFrom: away?.own && settings.assists.branch ? away.moves[away.at - 2]?.fen ?? away.start : undefined,
    arrows,
    marks,
    lastMove: squares(last?.uci),
    onMove,
    step,
    /** Opens a move of the player's own line; its path starts at the first move away. */
    select: (path: CourseMove[]) => away && open({ ...away, at: path.length }),
    leave: () => setAway(null),
  };
}
/** Tells the lesson where the player is in the step, after every change. */
export function useKeep(frame: Frame, spot: unknown) {
  const text = JSON.stringify(spot);
  useEffect(() => {
    frame.keep(JSON.parse(text));
    // `keep` is a new function on every render and always does the same for one step.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
}

export type Aside = ReturnType<typeof useAside>;

/** The moves that lead to the position of a step, and what is needed to read the texts of the step. */
export function useStory(frame: Frame, start: string, moves: { fen: string }[]) {
  const history = useMemo(() => createHistory(frame.course), [frame.course]);
  return useMemo(() => {
    const before = history.pathTo(start) ?? [];
    const lead = before.length ? [START_FEN, ...before.map((move) => move.fen)] : [start];
    const readers = new Map<string, Reader>();
    /** A reader for texts about the position after the first `count` moves of `line`. */
    const reader = (line: { fen: string }[] = moves, count = 0): Reader => {
      const positions = [...lead, ...line.map((move) => move.fen)];
      const key = [count, ...positions].join('|');
      const known = readers.get(key) ?? createReader(positions, line[count - 1]?.fen ?? start, (ply) => history.around(positions[positions.length - 1], ply));
      readers.set(key, known);
      return known;
    };
    /** The whole game: the moves that lead to the step, those of the step and then `line`, which may start elsewhere in the course. */
    const game = (own: { uci: string }[], line?: Line): Line => {
      const led = (path: { uci: string }[]): Line => ({ start: path === before && !path.length ? start : START_FEN, moves: path.map((move) => move.uci), at: path.length });
      const here = led(before);
      here.moves.push(...own.map((move) => move.uci));
      here.at = here.moves.length;
      if (!line) return here;
      const known = history.pathTo(line.start);
      return joinLines(here, line) ?? (known && joinLines(led(known), line)) ?? line;
    };
    return { before, last: before[before.length - 1], reader, game };
  }, [history, start, moves]);
}
export type Story = ReturnType<typeof useStory>;
