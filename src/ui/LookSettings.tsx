import type { CSSProperties } from 'react';
import type { SettingsProps } from './Play';
import { Colors } from './ColorPicker';
import { BOARDS, boardVariables, PIECES, pieceVariables, sameBoard, TEXTURES, type BoardLook, type PieceSet } from './look';
import { PickLine, Presets, type PickProps } from './PresetTools';
import { presetId, type BoardPreset } from './presets';
import { Sample } from './Sample';

const COLORS = [
  ['light', 'Светлые клетки', ['#f5efe0', '#ecdcbf', '#e8d5ae', '#dcb98a', '#eeeed2', '#dfe6ec', '#ebe3f3', '#a9adb3']],
  ['dark', 'Тёмные клетки', ['#a9704f', '#8f6242', '#87401f', '#769656', '#5f8268', '#7a9ab5', '#927db3', '#6a7079']],
  ['last', 'Последний ход', ['#ffb020', '#ffd02a', '#f5d90a', '#ff8a5c', '#e86a8a', '#6fc3df', '#7bc67b', '#b58cf0']],
] as const;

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
      <Sample />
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
          <Colors list={COLORS} value={board} onChange={(key, value) => edit({ [key]: value })} />
        </section>
      </div>
    </div>
  );
}
