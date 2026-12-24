import { useState, type CSSProperties } from 'react';
import type { SettingsProps } from './Play';
import { ColorPicker } from './ColorPicker';
import { BOARDS, boardVariables, PIECES, pieceVariables, sameBoard, TEXTURES, type BoardLook, type PieceSet } from './look';
import { MiniBoard } from './MiniBoard';
import { PickLine, Presets, type PickProps } from './PresetTools';
import { presetId, type BoardPreset } from './presets';

const SAMPLE = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R';
const ARROWS = [{ uci: 'c5f2', tone: 'good' as const, main: true }, { uci: 'e8g8', tone: 'other' as const, label: '2' }];
const COLORS = [['light', 'Светлые клетки'], ['dark', 'Тёмные клетки'], ['last', 'Последний ход']] as const;
const SWATCHES = {
  light: ['#f5efe0', '#ecdcbf', '#e8d5ae', '#dcb98a', '#eeeed2', '#dfe6ec', '#ebe3f3', '#a9adb3'],
  dark: ['#a9704f', '#8f6242', '#87401f', '#769656', '#5f8268', '#7a9ab5', '#927db3', '#6a7079'],
  last: ['#ffb020', '#ffd02a', '#f5d90a', '#ff8a5c', '#e86a8a', '#6fc3df', '#7bc67b', '#b58cf0'],
};

/** Where a square of the sample stands, for the side of White. */
const place = (square: string): CSSProperties => ({ left: `${(square.charCodeAt(0) - 97) * 12.5}%`, top: `${(8 - Number(square[1])) * 12.5}%` });

/** Three by three squares with two pieces: enough to tell one board from another. */
function Thumb({ board, pieces }: { board?: BoardLook; pieces?: PieceSet }) {
  return (
    <span className="thumb cg-wrap" aria-hidden="true" style={{ ...(board && boardVariables(board)), ...(pieces && pieceVariables(pieces)) } as CSSProperties}>
      <piece className="king black" />
      <piece className="knight white" />
    </span>
  );
}

/** The look of every board in the trainer: ready ones, the player's own and the pieces. */
export function LookSettings({ settings, change }: SettingsProps) {
  const { board, own, pieces } = settings.look;
  const set = (part: Partial<typeof settings.look>) => change({ look: { ...settings.look, ...part } });
  const edit = (part: Partial<BoardLook>) => {
    const next = { ...board, ...part };
    set({ board: next, own: next });
  };
  const [open, setOpen] = useState<(typeof COLORS)[number][0] | null>(null);
  const mine = settings.presets.filter((preset): preset is BoardPreset => preset.kind === 'board');
  const unsaved = own && !BOARDS.some(([, ready]) => sameBoard(ready, own)) && !mine.some((preset) => sameBoard(preset.board, own)) ? own : null;
  const save = (name: string) => {
    const preset: BoardPreset = { id: presetId(), name, kind: 'board', board, pieces };
    change({ presets: [...settings.presets.filter((old) => old.kind !== 'board' || old.name !== name), preset] });
  };
  const ownLines: PickProps[] = mine.map((preset) => ({
    preset,
    name: preset.name,
    media: <Thumb board={preset.board} pieces={preset.pieces} />,
    chosen: sameBoard(preset.board, board) && preset.pieces === pieces,
    onChoose: () => set({ board: preset.board, pieces: preset.pieces }),
    remove: () => change({ presets: settings.presets.filter((old) => old !== preset) }),
  }));
  if (unsaved) ownLines.unshift({ name: 'Своя', text: 'Не сохранена', media: <Thumb board={unsaved} />, chosen: sameBoard(unsaved, board), onChoose: () => set({ board: unsaved }) });
  const ready: PickProps[] = BOARDS.map(([name, look]) => ({ name, media: <Thumb board={look} />, chosen: sameBoard(look, board), onChoose: () => set({ board: look }) }));
  const now = [...ownLines, ...ready].find((line) => line.chosen);
  return (
    <div className="look">
      <div className="look-sample">
        <div className="preview">
          <MiniBoard fen={SAMPLE} arrows={ARROWS} />
          <i className="moved-from" style={place('b1')} />
          <i className="moved-to" style={place('c3')} />
        </div>
      </div>
      <div className="look-tune">
        <section>
          <h3>Доска</h3>
          <Presets
            label="Доска"
            now={now ?? { name: 'Своя', text: 'Не сохранена', media: <Thumb board={board} /> }}
            own={ownLines}
            ready={ready}
            presets={mine}
            fileName="Мои доски"
            save={save}
            add={(added) => change({ presets: [...settings.presets, ...added] })}
          />
        </section>
        <section>
          <h3>Фигуры</h3>
          <ul className="picks pairs" role="group" aria-label="Фигуры">
            {PIECES.map(([id, name]) => <PickLine key={id} media={<Thumb pieces={id} />} name={name} chosen={pieces === id} onChoose={() => set({ pieces: id })} />)}
          </ul>
        </section>
        <section>
          <h3>Материал</h3>
          <div className="filters" role="group" aria-label="Материал">
            {TEXTURES.map(([id, name]) => <button key={id} className="chip" aria-pressed={board.texture === id} onClick={() => edit({ texture: id })}>{name}</button>)}
          </div>
        </section>
        <section>
          <h3>Цвета</h3>
          <div className="colors">
            {COLORS.map(([key, name]) => (
              <div key={key}>
                <button className="color" aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}>
                  <i style={{ background: board[key] }} />
                  <span>{name}</span>
                  <span className="muted num">{board[key]}</span>
                </button>
                {open === key && <ColorPicker label={name} value={board[key]} swatches={SWATCHES[key]} onChange={(value) => edit({ [key]: value })} />}
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
