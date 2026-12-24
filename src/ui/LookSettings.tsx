import type { CSSProperties } from 'react';
import { Choice } from './kit';
import { BOARDS, boardVariables, PIECES, pieceVariables, sameBoard, type BoardLook, type Look } from './look';
import { MiniBoard } from './MiniBoard';

const SAMPLE = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R';

/** Where a square of the sample stands, for the side of White. */
const place = (square: string): CSSProperties => ({ left: `${(square.charCodeAt(0) - 97) * 12.5}%`, top: `${(8 - Number(square[1])) * 12.5}%` });

interface Props {
  look: Look;
  change: (part: Partial<Look>) => void;
}

/** The look of every board in the trainer: ready ones, the player's own colours and the pieces. */
export function LookSettings({ look, change }: Props) {
  const { board, own, pieces } = look;
  const edit = (part: Partial<BoardLook>) => {
    const next = { ...board, ...part };
    change({ board: next, own: next });
  };
  const boards = own && !BOARDS.some(([, ready]) => sameBoard(ready, own)) ? [...BOARDS, ['Своя', own] as const] : BOARDS;
  const color = (key: 'light' | 'dark' | 'last', name: string) => (
    <>
      <label htmlFor={`color-${key}`}>{name}</label>
      <input id={`color-${key}`} type="color" value={board[key]} onChange={(event) => edit({ [key]: event.target.value })} />
    </>
  );
  return (
    <section>
      <h3>Доска и фигуры</h3>
      <div className="look">
        <div className="preview">
          <MiniBoard fen={SAMPLE} />
          <i className="moved-from" style={place('b1')} />
          <i className="moved-to" style={place('c3')} />
        </div>
        <div>
          <div className="swatches" role="group" aria-label="Доска">
            {boards.map(([name, ready]) => (
              <button key={name} className="swatch" aria-pressed={sameBoard(ready, board)} onClick={() => change({ board: ready })}>
                <i style={boardVariables(ready) as CSSProperties} />
                {name}
              </button>
            ))}
          </div>
          <div className="swatches" role="group" aria-label="Фигуры">
            {PIECES.map(([id, name]) => (
              <button key={id} className="swatch" aria-pressed={pieces === id} onClick={() => change({ pieces: id })}>
                <span className="cg-wrap" style={pieceVariables(id) as CSSProperties}>
                  <piece className="knight white" />
                  <piece className="king black" />
                </span>
                {name}
              </button>
            ))}
          </div>
        </div>
      </div>
      <h4>Свои цвета</h4>
      <div className="settings">
        {color('light', 'Светлые клетки')}
        {color('dark', 'Тёмные клетки')}
        {color('last', 'Последний ход')}
        <span>Рисунок клеток</span>
        <Choice label="Рисунок клеток" value={board.texture} options={[['none', 'Гладкий'], ['wood', 'Дерево'], ['marble', 'Мрамор']]} onChange={(texture) => edit({ texture })} />
      </div>
    </section>
  );
}
