import { Bookmark as BookmarkIcon, BookmarkCheck } from 'lucide-react';
import { useState } from 'react';
import { positionBookmark, positionId, stepBookmark, stepId, TITLE_LENGTH, type Bookmark } from '../lib/bookmark';
import type { Course, Side } from '../lib/course';
import type { Item } from '../lib/lesson';
import { api } from './api';
import { IconButton, Popover } from './kit';
import { useLoaded } from './useLoaded';

type Say = (text: string, undo?: () => void) => void;

/** The player's bookmarks and what can be done with them. `say` shows how it went. */
export function useBookmarks(say: Say) {
  const { data, error, refresh } = useLoaded('bookmarks', api.bookmarks);
  const attempt = async (work: () => Promise<unknown>, done?: () => void) => {
    try {
      await work();
      done?.();
    } catch (reason) {
      say((reason as Error).message);
    }
    await refresh();
  };
  const save = (bookmark: Bookmark, done?: () => void) => attempt(() => api.saveBookmark(bookmark), done);
  return {
    bookmarks: data,
    error,
    save,
    remove: (bookmark: Bookmark) => attempt(() => api.removeBookmark(bookmark.id), () => say('Закладка убрана', () => void save(bookmark))),
  };
}

/** A name for a bookmark. */
export function TitleForm({ value = '', placeholder, onSave }: { value?: string; placeholder?: string; onSave: (title: string) => void }) {
  const [title, setTitle] = useState(value);
  return (
    <form className="inline-form" onSubmit={(event) => { event.preventDefault(); onSave(title); }}>
      <input aria-label="Название закладки" placeholder={placeholder} value={title} maxLength={TITLE_LENGTH} autoFocus onChange={(event) => setTitle(event.target.value)} />
      <button type="submit">Сохранить</button>
    </form>
  );
}

/** The button in the sandbox: a position gets a name, and a second press takes the bookmark away. */
export function PositionBookmark({ fen, side, say }: { fen: string | null; side: Side; say: Say }) {
  const { bookmarks, save, remove } = useBookmarks(say);
  const saved = fen && bookmarks?.find(({ id }) => id === positionId(fen));
  if (saved) return <IconButton icon={BookmarkCheck} label="Убрать из закладок" pressed onClick={() => void remove(saved)} />;
  if (!fen || !bookmarks) return <IconButton icon={BookmarkIcon} label="В закладки" disabled />;
  return (
    <Popover label="В закладки" className="icon-button" trigger={<BookmarkIcon size={20} strokeWidth={1.75} />}>
      {(close) => (
        <TitleForm
          placeholder="Название позиции"
          onSave={(title) => {
            close();
            void save(positionBookmark(title, fen, side, Date.now()), () => say('Позиция в закладках'));
          }}
        />
      )}
    </Popover>
  );
}

/** The button in a lesson: the open step is added with the move it stands on. `spot` tells that move. */
export function StepBookmark({ course, item: { lesson, step }, spot, say }: { course: Course; item: Item; spot: () => unknown; say: Say }) {
  const { bookmarks, save, remove } = useBookmarks(say);
  const saved = bookmarks?.find(({ id }) => id === stepId(course.id, step.id));
  return (
    <IconButton
      icon={saved ? BookmarkCheck : BookmarkIcon}
      label={saved ? 'Убрать раздел из закладок' : 'Раздел в закладки'}
      pressed={!!saved}
      disabled={!bookmarks}
      onClick={() => void (saved ? remove(saved) : save(stepBookmark(course, lesson, step, spot(), Date.now()), () => say('Раздел в закладках')))}
    />
  );
}
