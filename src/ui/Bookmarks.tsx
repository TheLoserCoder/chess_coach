import { Pencil, Trash2 } from 'lucide-react';
import type { Bookmark } from '../lib/bookmark';
import { figurine } from '../lib/uci';
import { BoardPicture } from './BoardPicture';
import { TitleForm, useBookmarks } from './BookmarkButtons';
import { Bone, BoneEmpty } from './bones';
import { Empty, IconButton, Popover, useToast } from './kit';
import { href } from './router';
import { savePlace } from './storage';
import { useShape } from './useLoaded';

const groups = [['steps', 'Разделы уроков'], ['positions', 'Мои позиции']] as const;
const NOTHING = 'Здесь появятся позиции из песочницы и разделы уроков. Добавляет их значок закладки над панелью справа от доски.';

const aboutOf = ({ place, fen }: Bookmark) => (place ? `${place.courseTitle}. ${place.lessonTitle}` : fen.split(' ')[1] === 'w' ? 'Ход белых' : 'Ход чёрных');
const day = (at: number) => new Date(at).toLocaleDateString('ru', { day: 'numeric', month: 'short' });

interface CardProps {
  bookmark: Bookmark;
  onRename: (title: string) => void;
  onRemove: () => void;
}

function Card({ bookmark, onRename, onRemove }: CardProps) {
  const { title, fen, side, at, place } = bookmark;
  return (
    <article className="card">
      <a
        href={place ? href('lessons', place.course, place.lesson) : `#/sandbox?${new URLSearchParams({ fen, side })}`}
        // A lesson opens where it was left, so the bookmark becomes that place.
        onClick={() => place && savePlace(place.course, place.lesson, place.step, place.spot)}
      >
        <BoardPicture fen={fen} orientation={side} />
        <h3>{figurine(title)}</h3>
        <p className="muted">{aboutOf(bookmark)}</p>
      </a>
      <div className="card-foot">
        <span className="muted">{day(at)}</span>
        <span className="gap" />
        <Popover label={`Переименовать «${title}»`} className="icon-button" trigger={<Pencil size={20} strokeWidth={1.75} />}>
          {(close) => <TitleForm value={title} onSave={(name) => { close(); if (name.trim() && name.trim() !== title) onRename(name.trim()); }} />}
        </Popover>
        <IconButton icon={Trash2} label={`Убрать «${title}»`} onClick={onRemove} />
      </div>
    </article>
  );
}

/** Positions and steps of lessons the player wants to come back to. */
export function Bookmarks() {
  const [toast, say] = useToast();
  const { bookmarks, error, save, remove } = useBookmarks(say);
  const lists = bookmarks && { steps: bookmarks.filter(({ place }) => place), positions: bookmarks.filter(({ place }) => !place) };
  const shape = useShape('bookmarks', lists && groups.map(([key]) => lists[key].map((item) => ({ title: figurine(item.title), text: aboutOf(item) }))), [[], []]);
  return (
    <main className="page">
      <header className="page-header"><h1>Закладки</h1></header>
      {error && <p className="error" role="alert">{error}</p>}
      {bookmarks?.length === 0 && <Empty text={NOTHING} action={<a className="button" href="#/sandbox">Открыть песочницу</a>} />}
      {!lists && !error && shape.every((list) => !list.length) && <BoneEmpty text={NOTHING} action />}
      {groups.map(([key, name], i) => (lists ? lists[key] : shape[i]).length > 0 && (
        <section key={key} aria-label={name}>
          <h2>{name}</h2>
          <div className="cards">
            {lists
              ? lists[key].map((item) => <Card key={item.id} bookmark={item} onRename={(title) => void save({ ...item, title })} onRemove={() => void remove(item)} />)
              : shape[i].map(({ title, text }, n) => (
                <div key={n} className="card" aria-hidden="true"><i className="bone mini-place" /><h3><Bone text={title} /></h3><p><Bone text={text} /></p><div className="card-foot" /></div>
              ))}
          </div>
        </section>
      ))}
      {toast}
    </main>
  );
}
