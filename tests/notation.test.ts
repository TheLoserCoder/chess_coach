import { Chess } from 'chess.js';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it, test } from 'vitest';
import type { Course, CourseMove } from '../src/lib/course';
import { createHistory } from '../src/lib/history';
import { puzzleMoves } from '../src/lib/lesson';
import { createReader } from '../src/lib/notation';
import { START_FEN } from '../src/lib/tree';
import { coursesDir } from './lessons';

const at = (moves: string) => {
  const chess = new Chess();
  for (const san of moves.split(' ')) chess.move(san);
  return chess.fen();
};
const moves = (text: string, line: string[], current: string) =>
  createReader(line, current).read(text).flatMap(({ move, square }) => (move ? [move.uci] : square ? [square] : []));

describe('moves in texts', () => {
  const start = at('e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5');
  it('follows a line from the first move and tells squares from moves', () => {
    expect(moves('После 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nf6 белые играют 4.Ng5 и бьют на f7. Обычно 4...d5.', [START_FEN], start)).toEqual([
      'e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'f3g5', 'f7', 'd7d5',
    ]);
  });
  it('continues a side line from the text', () => {
    expect(moves('4...Bc5 5.Nxf7 Bxf2+, а на 6.Kf1 есть 6...Qe7.', [], start)).toEqual(['f8c5', 'g5f7', 'c5f2', 'e1f1', 'd8e7']);
  });
  it('shows plans for the side that is not to move', () => {
    expect(moves('План: ...d6 и Qe8.', [], at('e4 e5 Nf3'))).toEqual(['d7d6']);
    expect(moves('План: ...d6.', [], at('e4 e5'))).toEqual(['d7d6']);
  });
  it('takes a lone square for a move of a pawn only within a list of moves', () => {
    const french = at('e4 e6 d4 d5 e5 c5');
    expect(moves('Рычаг ...f6. Ферзь с b6 давит на d4, конь идёт через h6 на f5.', [], french)).toEqual(['f7f6', 'b6', 'd4', 'h6', 'f5']);
    expect(moves('Ферзь выходит ходом ...Qb6, конь идёт на f5: ...Nh6 и ...Nf5.', [], french)).toEqual(['d8b6', 'f5', 'g8h6', 'h6f5']);
    expect(moves('План: Bc4, рокировка, c3 и d4.', [], at('e4 e5 Nf3 Nc6'))).toEqual(['f1c4', 'c2c3', 'd2d4']);
    expect(moves('На ...c5 идём d5, на ...e5 тоже, но не бьём dxc5.', [], at('d4 Nf6 c4 g6 Nc3'))).toEqual(['c7c5', 'd5', 'e7e5', 'd4c5']);
  });
});

const courses = readdirSync(coursesDir).map((file) => JSON.parse(readFileSync(`${coursesDir}/${file}`, 'utf8')) as Course);
test.each(courses.map((course) => [course.title, course] as const))('every move in the texts of «%s» can be shown', (_, course) => {
  const history = createHistory(course);
  const missed: string[] = [];
  const read = (step: string, line: string[], current: string, ...texts: (string | undefined)[]) => {
    if (!texts.some(Boolean)) return;
    // Other positions of the course serve numbered moves only, and gathering them for every move of a big course takes minutes.
    const numbered = texts.some((text) => text && /\d(\.|…)/.test(text));
    const reader = createReader(line, current, numbered ? (ply) => history.around(line[line.length - 1], ply) : undefined);
    for (const text of texts) if (text) reader.read(text);
    missed.push(...reader.unresolved.map((move) => `${step}: ${move}`));
  };
  const readLine = (step: string, before: string[], line: CourseMove[]) => {
    const positions = [...before];
    for (const move of line) {
      for (const side of move.variations ?? []) readLine(step, positions, side);
      positions.push(move.fen);
      read(step, positions, move.fen, move.comment, move.article);
    }
  };
  for (const section of course.sections) for (const lesson of section.lessons) for (const step of lesson.steps) {
    const fen = step.fen ?? START_FEN;
    const path = history.pathTo(fen);
    // An endgame stands on its own: no line of a course leads to it from the first move.
    // That is any position of a course of the group `endgame`, and elsewhere a position with a handful of pieces.
    const endgame = course.group === 'endgame' || fen.split(' ')[0].replace(/[^a-z]/gi, '').length <= 6;
    if (!path && step.type !== 'puzzle' && section.kind !== 'practice' && !endgame) missed.push(`${step.id}: no way from the first move`);
    const before = [START_FEN, ...(path ?? []).map((move) => move.fen), fen];
    if (step.type === 'line') {
      read(step.id, [...before, ...step.moves.map((move) => move.fen)], fen, step.text);
      readLine(step.id, before, [...step.moves, ...(step.next ?? [])]);
      read(step.id, [...before, ...step.moves.map((move) => move.fen)], step.moves[step.moves.length - 1].fen, step.outcome);
    } else if (step.type === 'puzzle') {
      const solved = [fen, ...puzzleMoves(step).map((move) => move.fen)];
      read(step.id, solved, fen, step.explain);
      readLine(step.id, solved, step.next ?? []);
    }
    else read(step.id, before, fen, step.text);
  }
  expect(missed).toEqual([]);
}, 90_000);
