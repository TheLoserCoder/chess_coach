import { Bookmark as Bookmarked, BookOpen, FlaskConical, FunnelX, Pencil, Search, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { fits, kindOf, type Bookmark, type BookmarkFilter, type BookmarkKind } from '../lib/bookmark';
import { figurine } from '../lib/uci';
import { BoardPicture } from './BoardPicture';
import { TitleForm, useBookmarks } from './BookmarkButtons';
import { Bone, BoneEmpty } from './bones';
import { Chips, TagPicker } from './Filters';
import { Empty, IconButton, Popover, useToast } from './kit';
import { href, replace } from './router';
import { savePlace } from './storage';
import { useShape } from './useLoaded';

/** Each one: its name in the side panel, its icon and the heading over its cards. */
const groups = [['steps', 'Разделы', BookOpen, 'Разделы уроков'], ['positions', 'Позиции', FlaskConical, 'Мои позиции']] as const;
const NOTHING = 'Здесь появятся позиции из лаборатории и разделы уроков. Добавляет их значок закладки над панелью справа от доски.';

const aboutOf = ({ place, fen }: Bookmark) => (place ? `${place.courseTitle}. ${place.lessonTitle}` : fen.split(' ')[1] === 'w' ? 'Ход белых' : 'Ход чёрных');
const day = (at: number) => new Date(at).toLocaleDateString('ru', { day: 'numeric', month: 'short' });

interface CardProps {
  bookmark: Bookmark;
  /** The tags of all bookmarks, to choose from. */
  tags: string[];
  onChange: (part: Partial<Bookmark>) => void;
  onRemove: () => void;
}

function EditWindow({ bookmark, tags, onChange, close }: Pick<CardProps, 'bookmark' | 'tags' | 'onChange'> & { close: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  // The window of the last card opens below the edge of the page.
  useEffect(() => {
    root.current?.parentElement?.scrollIntoView({ block: 'nearest' });
  }, []);
  const rename = (name: string) => {
    close();
    if (name.trim() && name.trim() !== bookmark.title) onChange({ title: name.trim() });
  };
  return (
    <div className="tag-window" ref={root}>
      <TitleForm value={bookmark.title} onSave={rename} />
      <strong>Теги</strong>
      <TagPicker
        chosen={bookmark.tags}
        all={tags}
        onToggle={(name, on) => onChange({ tags: on ? [...new Set([...bookmark.tags, name])] : bookmark.tags.filter((item) => item !== name) })}
      />
    </div>
  );
}

function Card({ bookmark, tags, onChange, onRemove }: CardProps) {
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
        <Popover label={`Изменить «${title}»`} className="icon-button" trigger={<Pencil size={20} strokeWidth={1.75} />}>
          {(close) => <EditWindow bookmark={bookmark} tags={tags} onChange={onChange} close={close} />}
        </Popover>
        <IconButton icon={Trash2} label={`Убрать «${title}»`} onClick={onRemove} />
      </div>
    </article>
  );
}

type Shape = Record<BookmarkKind, { title: string; text: string }[]>;
const addressOf = (query: URLSearchParams) => `${href('bookmarks')}${query.size ? `?${query}` : ''}`;

/** Positions and steps of lessons the player wants to come back to, with the same side panel as the lessons page. */
export function Bookmarks({ query }: { query: URLSearchParams }) {
  const [toast, say] = useToast();
  const { bookmarks, error, save, remove } = useBookmarks(say);
  const [open, setOpen] = useState(false);
  const all = bookmarks ?? [];
  const sorted = (names: string[]) => [...new Set(names)].sort((a, b) => a.localeCompare(b, 'ru'));
  const tags = useShape('bookmark-tags', bookmarks && sorted(all.flatMap((item) => item.tags)), []);
  const courses = useShape('bookmark-courses', bookmarks && [...new Map(all.flatMap(({ place }) => (place ? [[place.course, place.courseTitle] as const] : [])))], []);

  const one = (key: string) => query.get(key) ?? '';
  // A tag or a course that no bookmark has any more must not hide everything.
  const filter = {
    text: one('q'),
    kind: groups.find(([kind]) => kind === one('kind'))?.[0] ?? '',
    side: one('side'),
    course: courses.some(([id]) => id === one('course')) ? one('course') : '',
    tags: query.getAll('tag').filter((name) => tags.includes(name)),
  } satisfies BookmarkFilter;
  const count = (change: BookmarkFilter) => all.filter((item) => fits(item, { ...filter, ...change })).length;
  const shown = all.filter((item) => fits(item, filter));
  const used = [filter.side, filter.course, ...filter.tags].filter(Boolean).length;
  const shape = useShape<Shape>('bookmark-cards', bookmarks && {
    steps: shown.filter((item) => kindOf(item) === 'steps').map((item) => ({ title: figurine(item.title), text: aboutOf(item) })),
    positions: shown.filter((item) => kindOf(item) === 'positions').map((item) => ({ title: figurine(item.title), text: aboutOf(item) })),
  }, { steps: [], positions: [] });
  const total = useShape('bookmark-count', bookmarks?.length, 0);

  const withValue = (key: string, value: string | string[]) => {
    const next = new URLSearchParams(query);
    next.delete(key);
    for (const item of [value].flat()) if (item) next.append(key, item);
    return next;
  };
  const toggle = (key: 'side' | 'course') => ({
    chosen: [filter[key]],
    possible: (value: string) => count({ [key]: value }) > 0,
    onToggle: (value: string) => replace(addressOf(withValue(key, filter[key] === value ? '' : value))),
  });
  const withTag = (name: string) => (filter.tags.includes(name) ? filter.tags.filter((item) => item !== name) : [...filter.tags, name]);

  return (
    <main className="page">
      <header className="page-header"><h1>Закладки</h1></header>
      {error && <p className="error" role="alert">{error}</p>}
      {total === 0 && (bookmarks ? <Empty text={NOTHING} action={<a className="button" href="#/sandbox">Открыть лабораторию</a>} /> : !error && <BoneEmpty text={NOTHING} action />)}
      {total > 0 && (
        <div className="module">
          <div className="module-side shelf-side">
            <div className="shelf-search">
              <label className="search">
                <Search size={20} strokeWidth={1.75} aria-hidden />
                <input type="search" aria-label="Поиск по закладкам" placeholder="Найти" value={filter.text} onChange={(event) => replace(addressOf(withValue('q', event.target.value)))} />
              </label>
              {(used > 0 || filter.text) && (
                <IconButton icon={FunnelX} label="Сбросить" onClick={() => replace(addressOf(new URLSearchParams(filter.kind && { kind: filter.kind })))} />
              )}
              <IconButton className="narrow-only" icon={SlidersHorizontal} label={used ? `Фильтры, включено: ${used}` : 'Фильтры'} pressed={open || used > 0} onClick={() => setOpen(!open)} />
            </div>
            <div className="parts" role="navigation" aria-label="Виды закладок">
              {([['', 'Все', Bookmarked], ...groups] as const).map(([kind, name, Icon]) => (
                <a key={name} href={addressOf(withValue('kind', kind))} aria-current={filter.kind === kind ? 'true' : undefined}>
                  <Icon size={20} strokeWidth={1.75} />
                  <span>{name}</span>
                  <span className="count-text">{bookmarks ? count({ kind }) : <Bone text="0" />}</span>
                </a>
              ))}
            </div>
            <div className={`shelf-filters${open ? ' open' : ''}`}>
              <Chips label="Играем за" options={[['white', 'Белых'], ['black', 'Чёрных']]} {...toggle('side')} />
              {courses.length > 0 && <Chips label="Модуль" options={courses} {...toggle('course')} />}
              {tags.length > 0 && (
                <Chips
                  label="Теги"
                  options={tags.map((name) => [name, name])}
                  chosen={filter.tags}
                  possible={(name) => count({ tags: withTag(name) }) > 0}
                  onToggle={(name) => replace(addressOf(withValue('tag', withTag(name))))}
                />
              )}
            </div>
          </div>
          <div className="module-part" key={bookmarks ? 'ready' : 'bones'}>
            {bookmarks && !shown.length && <Empty text="Ничего не нашлось." />}
            {groups.map(([kind, , , name]) => shape[kind].length > 0 && (
              <section key={kind} aria-label={name}>
                <h2>{name}</h2>
                <div className="cards">
                  {bookmarks
                    ? shown.filter((item) => kindOf(item) === kind).map((item) => <Card key={item.id} bookmark={item} tags={tags} onChange={(part) => void save({ ...item, ...part })} onRemove={() => void remove(item)} />)
                    : shape[kind].map(({ title, text }, i) => (
                      <div key={i} className="card" aria-hidden="true"><i className="bone mini-place" /><h3><Bone text={title} /></h3><p><Bone text={text} /></p><div className="card-foot" /></div>
                    ))}
                </div>
              </section>
            ))}
          </div>
        </div>
      )}
      {toast}
    </main>
  );
}
