import { ArrowLeft, Bookmark, BookOpen, Crown, FunnelX, Lightbulb, ListChecks, Pencil, Plus, Search, Shield, SlidersHorizontal, Swords, Tags, Trash2, UserRound, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { firstMoveOf, GROUPS, groupOf, matches, modulesOf, shareOf, sortModules, themesOf, type GroupId, type ShelfFilter, type ShelfModule, type SortId, type StateId } from '../../lib/shelf';
import { api } from '../api';
import { Bone } from '../bones';
import { Empty, IconButton, Meter, Popover } from '../kit';
import { href, replace } from '../router';
import { read, write } from '../sync';
import { useLoaded, useShape } from '../useLoaded';
import { Cover } from './Cover';
import { ManageMenu, REMOVED, useManage, type MenuAction } from './Manage';
import { summaryOf, useCourses, type OpenCourse } from './useCourse';

type SavedTags = Record<string, string[]>;

const groups: Record<GroupId, [LucideIcon, string, string]> = {
  defences: [Shield, 'Защиты', 'Защиты и противоядия'],
  gambits: [Swords, 'Гамбиты', 'Гамбиты и контратаки'],
  ideas: [Lightbulb, 'Идеи', 'Общие идеи'],
  players: [UserRound, 'Игроки', 'Игроки'],
  endgame: [Crown, 'Эндшпиль', 'Эндшпиль'],
};

const states: [StateId, string][] = [['new', 'Новые'], ['started', 'В работе'], ['done', 'Готовы'], ['due', 'Повторить']];

const sorts: [SortId, string][] = [['more', 'Больше пройдено'], ['less', 'Меньше пройдено'], ['recent', 'Недавние'], ['title', 'По названию']];

const addressOf = (query: URLSearchParams) => `${href('lessons')}${query.size ? `?${query}` : ''}`;

/** The search and filters stay in place while a module is open. */
let lastAddress = href('lessons');
export const libraryAddress = () => lastAddress;

/** Tags are kept on courses; under this name, which no course can have, are those that must stay without any course. */
const OWN = '~tags';

/** A field for a new tag. A name that differs only in case is the tag that is there already. */
function NewTag({ all, onAdd }: { all: string[]; onAdd: (name: string) => void }) {
  const [name, setName] = useState('');
  const add = (event: FormEvent) => {
    event.preventDefault();
    const clean = name.trim();
    if (clean) onAdd(all.find((item) => item.toLowerCase() === clean.toLowerCase()) ?? clean);
    setName('');
  };
  return (
    <form className="inline-form" onSubmit={add}>
      <input aria-label="Новый тег" placeholder="Новый тег" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      <IconButton icon={Plus} label="Добавить тег" type="submit" />
    </form>
  );
}

/** Which tags a module has, with a field for a new one. */
function TagPicker({ chosen, all, onToggle }: { chosen: string[]; all: string[]; onToggle: (name: string, on: boolean) => void }) {
  return (
    <div className="tag-window">
      <NewTag all={all} onAdd={(name) => onToggle(name, true)} />
      <div className="filters">
        {all.map((item) => (
          <button key={item} className="chip" aria-pressed={chosen.includes(item)} onClick={() => onToggle(item, !chosen.includes(item))}>{item}</button>
        ))}
      </div>
    </div>
  );
}

interface TagEditorProps {
  all: string[];
  modules: ShelfModule<Item>[];
  onAdd: (name: string) => void;
  /** An empty name removes the tag from every module. */
  onRename: (from: string, to: string) => void;
  onToggle: (module: ShelfModule<Item>, name: string, on: boolean) => void;
}

/** All the tags: add one, rename, remove, and choose the modules of each. A new tag asks for its modules at once. */
function TagEditor({ all, modules, onAdd, onRename, onToggle }: TagEditorProps) {
  const [tag, setTag] = useState('');
  if (tag) {
    return (
      <div className="tag-window">
        <header>
          <IconButton icon={ArrowLeft} label="Ко всем тегам" onClick={() => setTag('')} />
          <strong>Модули с тегом «{tag}»</strong>
        </header>
        <div className="filters" role="group" aria-label={`Модули с тегом «${tag}»`}>
          {modules.map((module) => {
            const on = tagsOf(module).includes(tag);
            return <button key={module.title} className="chip" aria-pressed={on} onClick={() => onToggle(module, tag, !on)}>{module.title}</button>;
          })}
        </div>
      </div>
    );
  }
  return (
    <div className="tag-window">
      <NewTag all={all} onAdd={(name) => { onAdd(name); setTag(name); }} />
      {all.map((name) => (
        <div className="inline-form" key={name}>
          <input
            aria-label={`Тег ${name}`}
            defaultValue={name}
            maxLength={40}
            onBlur={(e) => e.target.value.trim() !== name && onRename(name, e.target.value.trim())}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
          <IconButton icon={ListChecks} label={`Модули с тегом «${name}»`} onClick={() => setTag(name)} />
        </div>
      ))}
      <p className="muted">Чтобы убрать тег, сотрите его название. Кнопка справа выбирает модули.</p>
    </div>
  );
}

interface ChipsProps {
  label: string;
  options: (readonly [string, string])[];
  chosen: string[];
  /** Whether anything would be left with this option on. */
  possible: (key: string) => boolean;
  onToggle: (key: string) => void;
  extra?: ReactNode;
}

function Chips({ label, options, chosen, possible, onToggle, extra }: ChipsProps) {
  return (
    <section>
      <header><h2>{label}</h2>{extra}</header>
      <div className="filters" role="group" aria-label={label}>
        {options.map(([key, name]) => (
          <button key={key} className="chip" aria-pressed={chosen.includes(key)} disabled={!chosen.includes(key) && !possible(key)} onClick={() => onToggle(key)}>{name}</button>
        ))}
      </div>
    </section>
  );
}

type Item = OpenCourse & ReturnType<typeof summaryOf> & { tags: string[] };

const tagsOf = ({ items }: ShelfModule<Item>) => [...new Set(items.flatMap((item) => item.tags))];

const aboutOf = (items: Item[], { summary } = items[0].course) => (items.length > 1 ? `Варианты: ${items.map((item) => item.course.variant).join(', ')}` : summary);

/** The cards as they stood under an address. */
interface ShelfShape {
  address: string;
  groups: { id: GroupId; cards: { title: string; text: string }[] }[];
}
const usualCards = Array.from({ length: 4 }, () => ({ title: 'Название модуля', text: 'Две строки о том, чему учит этот модуль и для кого он' }));
const usualShelf: ShelfShape = { address: '', groups: [{ id: 'defences', cards: usualCards }, { id: 'gambits', cards: usualCards }] };

function CardBones({ shape }: { shape: ShelfShape }) {
  return (
    <div className="module-part" aria-hidden="true">
      {shape.groups.map(({ id, cards }) => (
        <section key={id}>
          <h2>{groups[id][2]}</h2>
          <div className="cards">
            {cards.map(({ title, text }, i) => (
              <div key={i} className="card"><i className="bone mini-place" /><h3><Bone text={title} /></h3><p><Bone text={text} /></p><div className="card-foot" /></div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

interface ModuleCardProps {
  module: ShelfModule<Item>;
  /** Variants that fit the filters. */
  fit: Item[];
  all: string[];
  onTag: (module: ShelfModule<Item>, name: string, on: boolean) => void;
  actions: MenuAction[];
}

function ModuleCard({ module, fit, all, onTag, actions }: ModuleCardProps) {
  const { title, items } = module;
  const { course } = fit.find((item) => item.started && item.share < 1) ?? fit[0];
  const share = shareOf(module);
  return (
    <article className="card">
      <a href={href('lessons', course.id)}>
        <Cover course={course} />
        <h3>{title}</h3>
        <p className="muted">{aboutOf(items, course)}</p>
      </a>
      <div className="card-foot">
        <Meter share={share} label={`Пройдено ${Math.round(share * 100)}%`} />
        <Popover label={`Теги модуля «${title}»`} className="icon-button" trigger={<Tags size={20} strokeWidth={1.75} />}>
          {() => <TagPicker chosen={tagsOf(module)} all={all} onToggle={(name, on) => onTag(module, name, on)} />}
        </Popover>
        <ManageMenu label={`Действия с модулем «${title}»`} actions={actions} />
      </div>
    </article>
  );
}

export function Library({ query }: { query: URLSearchParams }) {
  const { courses, removed, error } = useCourses();
  const { toast, moduleActions, allActions } = useManage();
  const { data: loaded, error: noTags } = useLoaded('categories', api.categories);
  /** Changed here, on top of what came from the server. */
  const [changed, setChanged] = useState<SavedTags>({});
  const saved = useMemo(() => loaded && { ...loaded, ...changed }, [loaded, changed]);
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    lastAddress = addressOf(query);
  }, [query]);

  const items = useMemo(
    () => (saved ? courses ?? [] : []).map((item) => ({ ...item, ...summaryOf(item), tags: saved![item.course.id] ?? item.course.tags })),
    [courses, saved],
  );
  const [sort, setSort] = useState<SortId>(() => sorts.find(([id]) => id === read('shelf-sort'))?.[0] ?? 'more');
  const modules = useMemo(() => modulesOf(items), [items]);
  const own = saved?.[OWN] ?? [];
  const ready = !!courses && !!saved;
  // Until the courses come, the filters are those of the last time.
  const names = useShape('shelf-tags', ready ? [...new Set([...items.flatMap((item) => themesOf(item.tags)), ...own])].sort((a, b) => a.localeCompare(b, 'ru')) : undefined, []);
  const moves = useShape('shelf-moves', ready ? [...new Set(items.flatMap((item) => firstMoveOf(item.course) ?? []))].sort().reverse() : undefined, ['1.e4', '1.d4']);

  const removedCount = useShape('shelf-removed', removed?.length, 0);

  const one = (key: string) => query.get(key) ?? '';
  const filter = {
    text: one('q'),
    group: GROUPS.find((id) => id === one('group')),
    side: one('side'),
    move: one('move'),
    state: one('state'),
    // A tag that was removed since then must not hide everything.
    themes: query.getAll('tag').filter((name) => names.includes(name)),
  } satisfies ShelfFilter;
  const count = (change: ShelfFilter) => modules.filter((module) => module.items.some((item) => matches(item, { ...filter, ...change }))).length;
  // A family stays whole when some of its variants fit; the card leads to one of these.
  const shown = sortModules(modules, sort, items.map((item) => item.course.id)).map((module) => ({ ...module, fit: module.items.filter((item) => matches(item, filter)) })).filter(({ fit }) => fit.length);
  const address = addressOf(query);
  const last = useShape<ShelfShape>('shelf', ready ? {
    address,
    groups: GROUPS.map((id) => ({ id, cards: shown.filter(({ fit }) => fit.some((item) => groupOf(item.course) === id)).map(({ title, items: variants }) => ({ title, text: aboutOf(variants) })) })).filter(({ cards }) => cards.length),
  } : undefined, usualShelf);
  const used = [filter.side, filter.move, filter.state, ...filter.themes].filter(Boolean).length;

  const withValue = (key: string, value: string | string[]) => {
    const next = new URLSearchParams(query);
    next.delete(key);
    for (const item of [value].flat()) if (item) next.append(key, item);
    return next;
  };
  const change = (key: string, value: string | string[]) => replace(addressOf(withValue(key, value)));
  const toggle = (key: 'side' | 'move' | 'state') => ({
    chosen: [filter[key]],
    possible: (value: string) => count({ [key]: value }) > 0,
    onToggle: (value: string) => change(key, filter[key] === value ? '' : value),
  });
  const withTheme = (name: string) => (filter.themes.includes(name) ? filter.themes.filter((item) => item !== name) : [...filter.themes, name]);

  const assign = (id: string, list: string[]) => {
    setChanged((all) => ({ ...all, [id]: list }));
    api.saveCategories(id, list).catch((reason) => setProblem(reason.message));
  };
  /** The tag stays in the list even when no module has it. */
  const keep = (name: string) => {
    if (!own.includes(name)) assign(OWN, [...own, name]);
  };
  /** Tags of a family are those of its variants together; a change goes to every variant. */
  const mark = ({ items: variants }: ShelfModule<Item>, name: string, on: boolean) => {
    keep(name);
    for (const { course, tags } of variants) {
      if (tags.includes(name) !== on) assign(course.id, on ? [...tags, name] : tags.filter((item) => item !== name));
    }
  };
  const rename = (from: string, to: string) => {
    for (const { course, tags } of items) {
      if (tags.includes(from)) assign(course.id, [...new Set(tags.map((name) => (name === from ? to : name)).filter(Boolean))]);
    }
    if (own.includes(from)) assign(OWN, [...new Set(own.map((name) => (name === from ? to : name)).filter(Boolean))]);
    if (filter.themes.includes(from)) change('tag', [...new Set(filter.themes.map((name) => (name === from ? to : name)))]);
  };

  return (
    <main className="page">
      <header className="page-header">
        <h1>Уроки</h1>
        <span className="gap" />
        <select aria-label="Сортировка" value={sort} onChange={(e) => { setSort(e.target.value as SortId); write('shelf-sort', e.target.value); }}>
          {sorts.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <a className="button icon-button narrow-only" href="#/bookmarks" aria-label="Закладки"><Bookmark size={20} strokeWidth={1.75} /></a>
        <ManageMenu label="Действия со всеми уроками" actions={allActions(items.some((item) => item.started))} />
      </header>
      {(error || noTags || problem) && <p className="error" role="alert">{error || noTags || problem}</p>}
      {courses?.length === 0 && <Empty text={removedCount ? 'Все модули удалены.' : 'Модулей пока нет.'} action={removedCount > 0 && <a className="button" href={href('lessons', REMOVED)}>Удалённые</a>} />}
      {(!ready || items.length > 0) && (
        <div className="module">
          <div className="module-side shelf-side">
            <div className="shelf-search">
              <label className="search">
                <Search size={20} strokeWidth={1.75} aria-hidden />
                <input type="search" aria-label="Поиск по урокам" placeholder="Найти" value={filter.text} onChange={(e) => change('q', e.target.value)} />
              </label>
              {(used > 0 || filter.text) && (
                <IconButton icon={FunnelX} label="Сбросить" onClick={() => replace(addressOf(new URLSearchParams(filter.group && { group: filter.group })))} />
              )}
              <IconButton className="narrow-only" icon={SlidersHorizontal} label={used ? `Фильтры, включено: ${used}` : 'Фильтры'} pressed={open || used > 0} onClick={() => setOpen(!open)} />
            </div>
            <div className="parts" role="navigation" aria-label="Группы модулей">
              {[undefined, ...GROUPS].map((id) => {
                const [Icon, name] = id ? groups[id] : [BookOpen, 'Все'];
                return (
                  <a key={name} href={addressOf(withValue('group', id ?? ''))} aria-current={filter.group === id ? 'true' : undefined}>
                    <Icon size={20} strokeWidth={1.75} />
                    <span>{name}</span>
                    <span className="count-text">{ready ? count({ group: id }) : <Bone text="0" />}</span>
                  </a>
                );
              })}
              {removedCount > 0 && (
                <a href={href('lessons', REMOVED)}>
                  <Trash2 size={20} strokeWidth={1.75} />
                  <span>Удалённые</span>
                  <span className="count-text">{removedCount}</span>
                </a>
              )}
            </div>
            <div className={`shelf-filters${open ? ' open' : ''}`}>
              <Chips label="Играем за" options={[['white', 'Белых'], ['black', 'Чёрных']]} {...toggle('side')} />
              <Chips label="Первый ход" options={moves.map((name) => [name, name])} {...toggle('move')} />
              <Chips label="Прогресс" options={states} {...toggle('state')} />
              <Chips
                label="Теги"
                options={names.map((name) => [name, name])}
                chosen={filter.themes}
                possible={(name) => count({ themes: withTheme(name) }) > 0}
                onToggle={(name) => change('tag', withTheme(name))}
                extra={(
                  <Popover label="Изменить теги" className="icon-button" trigger={<Pencil size={20} strokeWidth={1.75} />}>
                    {() => <TagEditor all={names} modules={modules} onAdd={keep} onRename={rename} onToggle={mark} />}
                  </Popover>
                )}
              />
            </div>
          </div>
          {ready ? <div className="module-part" key="ready">
            {!shown.length && <Empty text="Ничего не нашлось." />}
            {GROUPS.map((id) => {
              const list = shown.filter(({ fit }) => fit.some((item) => groupOf(item.course) === id));
              return list.length > 0 && (
                <section key={id} aria-label={groups[id][2]}>
                  <h2>{groups[id][2]}</h2>
                  <div className="cards">
                    {list.map((module) => <ModuleCard key={module.title} module={module} fit={module.fit} all={names} onTag={mark} actions={moduleActions(module.title, module.items)} />)}
                  </div>
                </section>
              );
            })}
          </div> : <CardBones shape={last.address === address ? last : usualShelf} />}
        </div>
      )}
      {toast}
    </main>
  );
}
