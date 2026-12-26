import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react';
import { moveSquares } from '../../lib/maia';
import type { TextMove } from '../../lib/notation';
import { createTree, currentNode, goTo, playMove, takeBack, type GameTree, type MoveInput } from '../../lib/tree';
import type { BoardArrow, BoardMark } from '../Arrows';
import { SILENT } from '../api';
import { go, href, visitNow } from '../router';
import { loadBranches, loadSettings, save } from '../storage';
import { keepBranch, type KeptBranch } from '../../lib/branches';

export type Side = 'white' | 'black';

export interface Message {
  id: number;
  role: 'player' | 'claude' | 'error';
  text: string;
  /** The position it was written about, and the positions that led there. */
  fen: string | null;
  line: string[];
  pending?: boolean;
  /** What Claude is busy with until the first words appear. */
  step?: 'look' | 'think' | 'count' | 'check' | 'lesson' | 'proof';
  /** What the words show on the board. */
  drawing?: Drawing;
  /** A lesson Claude has made. */
  lesson?: { course: string; id: string; title: string; summary?: string; steps: number };
  /** The subject of a lesson Claude could make. */
  offer?: string;
}

export interface Drawing {
  fen: string;
  arrows: BoardArrow[];
  marks: BoardMark[];
}

/** What a screen tells about its game. All of it is optional: the board itself reports its position. */
export interface Screen {
  title: string;
  /** What the teacher should know, such as the text of the lesson. */
  note?: string;
  /** The game that led to the position. */
  tree?: GameTree;
  /** Set only where moves may be added to the game itself. Elsewhere play goes on in a branch. */
  setTree?: (change: (tree: GameTree) => GameTree) => void;
}

interface Shown {
  fen: string;
  lastMove?: string;
  orientation: Side;
}

interface State {
  open: boolean;
  tab: 'chat' | 'people';
  messages: Message[];
  busy: boolean;
  /** Whether this computer has Claude Code. */
  available: boolean;
  connected: boolean;
  error: string;
  /** The side Claude plays. */
  side: Side | null;
  /** A game apart from the one on the screen, which waits underneath. */
  branch: GameTree | null;
  /** Branches the player has left. They stay until the player removes them. */
  kept: KeptBranch[];
  drawing: Drawing | null;
  /** The move or square in a text that the mouse is on. */
  target: { move?: TextMove; square?: string } | null;
  /** The position on the board, whichever board it is. */
  fen: string | null;
  orientation: Side;
}

let state: State = {
  open: false, tab: 'chat', messages: [], busy: false, available: true, connected: false, error: '',
  side: null, branch: null, kept: loadBranches(), drawing: null, target: null, fen: null, orientation: 'white',
};
const listeners = new Set<() => void>();
const set = (part: Partial<State>) => {
  state = { ...state, ...part };
  listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
/** One part of the state; the component renders again only when that part changes. */
export const useTutor = <T,>(pick: (state: State) => T): T => useSyncExternalStore(subscribe, () => pick(state));

const page = `page-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
/** The position in which Claude has been asked for its move. */
let asked = '';
let screen: Screen | null = null;
/** Under which name the open branch is kept. */
let branchId = '';
/** The visit of the screen a lesson was opened from: coming back to it opens the conversation again. */
let talkedAt = '';
let shown: Shown | null = null;

const same = (a: string, b: string) => a.split(' ').slice(0, 4).join(' ') === b.split(' ').slice(0, 4).join(' ');
export const sideToMove = (fen: string): Side => (fen.split(' ')[1] === 'w' ? 'white' : 'black');

function pathOf(tree: GameTree) {
  const path = [];
  for (let id: string | null = tree.current; id; id = tree.nodes[id].parent) path.unshift(tree.nodes[id]);
  return path;
}

async function call(method: string, path: string, body?: unknown): Promise<void> {
  const response = await fetch(`/api/${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => {
    throw new Error(SILENT);
  });
  if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? SILENT);
}

/** The board as the teacher should see it. While the player is `talking`, Claude gets ready for a question in advance. */
function snapshot() {
  const tree = state.branch ?? screen?.tree;
  const about = { page, title: state.branch ? `${screen?.title ?? 'Доска'}, отдельная ветка` : screen?.title ?? 'Доска', note: screen?.note, side: state.side, view: state.orientation, rating: loadSettings().rating, talking: state.open && state.tab === 'chat' };
  if (tree) {
    const path = pathOf(tree);
    return { ...about, start: path[0].fen, moves: path.slice(1).map((node) => node.move!.san), lastMove: path.at(-1)!.move?.uci };
  }
  return shown && { ...about, start: shown.fen, moves: [], lastMove: shown.lastMove };
}

let timer: number | undefined;
let sent = '';
let sending: Promise<void> = Promise.resolve();

/** Sends the board to the server once it rests. */
function publish(delay = 150) {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    const body = snapshot();
    const text = JSON.stringify(body);
    if (text === sent) return;
    sent = text;
    sending = sending
      .then(() => (body ? call('PUT', 'live/board', body) : call('DELETE', `live/board/${page}`)))
      .catch(() => void (sent = ''));
  }, delay);
}
/** Waits until the server knows what is on the board now. */
async function flush() {
  publish(0);
  await new Promise((resolve) => setTimeout(resolve, 5));
  await sending;
}

function refresh() {
  const tree = state.branch ?? screen?.tree;
  const fen = tree ? currentNode(tree).fen : shown?.fen ?? null;
  if (fen !== asked) asked = '';
  if (fen !== state.fen) set({ fen });
  publish();
  void claudeMoves();
}

/** Asks Claude for its move when it is its turn at the end of the game. */
async function claudeMoves() {
  const { side, fen, busy, connected, available } = state;
  const tree = state.branch ?? (screen?.setTree && screen.tree);
  if (!side || !fen || !tree || busy || !connected || !available || sideToMove(fen) !== side) return;
  if (currentNode(tree).children.length || asked === fen) return;
  asked = fen;
  await tutor.ask('');
}

const changeTree = (change: (tree: GameTree) => GameTree) => {
  if (state.branch) {
    set({ branch: change(state.branch) });
    refresh();
  } else screen?.setTree?.(change);
};

/** Puts the open branch away, so that it can be gone on with later. */
function keep() {
  const { branch, side } = state;
  if (!branch) return;
  const kept = keepBranch(state.kept, { id: branchId, title: screen?.title ?? 'Доска', side, orientation: state.orientation, at: Date.now(), tree: branch });
  if (kept === state.kept) return;
  set({ kept });
  save('branches', kept);
}
/** Opens a branch over the screen. The one that was open is kept. */
function openBranch(branch: GameTree, id = `b-${Date.now().toString(36)}`, part: Partial<State> = {}) {
  if (id !== branchId) keep();
  branchId = id;
  set({ branch, ...part });
}

const branchFrom = (start: string, moves: string[] = []): GameTree => {
  let tree = createTree(start);
  for (const san of moves) tree = playMove(tree, san) ?? tree;
  return tree;
};

const bold = ({ arrows, ...drawing }: Drawing): Drawing => ({ ...drawing, arrows: arrows.map((arrow) => ({ ...arrow, main: arrow.tone === 'good' })) });

type Event = { type: string; page?: string } & Record<string, never>;

/** The build this window was loaded from. */
let build: string | undefined;

function receive(event: Event) {
  if (event.page && event.page !== page) return;
  const now = () => currentNode((state.branch ?? screen?.tree)!);
  switch (event.type) {
    case 'hello':
      // The trainer was updated and started again behind this window.
      if (build !== undefined && build !== event.build) location.reload();
      build = event.build as string;
      set({ messages: event.messages, connected: true, ...(event.tutor as object) });
      sent = '';
      refresh();
      break;
    case 'tutor':
      set({ available: event.available, busy: event.busy });
      if (!state.busy) void claudeMoves();
      break;
    case 'message':
      set({ messages: [...state.messages, event.message] });
      break;
    case 'update':
      if ((event.message as Message).drawing) set({ drawing: bold((event.message as Message).drawing!) });
      set({ messages: state.messages.map((message) => (message.id === (event.message as Message).id ? { ...message, ...(event.message as Partial<Message>) } : message)) });
      break;
    case 'dropped':
      set({ messages: state.messages.filter((message) => message.id !== event.id) });
      break;
    case 'cleared':
      set({ messages: [] });
      break;
    case 'move': {
      const move = moveSquares(event.uci);
      if (!state.branch && !screen?.setTree) openBranch(createTree(event.before));
      if (same(now().fen, event.before)) changeTree((tree) => playMove(tree, move) ?? tree);
      break;
    }
    case 'back':
      if (!state.branch && !screen?.setTree) break;
      changeTree((tree) => {
        let next = tree;
        for (let i = 0; i < Number(event.plies); i++) next = takeBack(next);
        return next;
      });
      break;
    case 'position':
      openBranch(branchFrom(event.start, event.moves));
      refresh();
      break;
    case 'draw':
      set({ drawing: bold(event.drawing) });
      break;
  }
}

let events: EventSource | null = null;
function connect() {
  if (events) return;
  events = new EventSource(`/api/live/events?page=${page}`);
  events.onmessage = ({ data }) => receive(JSON.parse(data));
  events.onerror = () => state.connected && set({ connected: false, busy: false });
  // With several windows open the teacher looks at the one the player has come back to.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') return;
    sent = '';
    publish();
  });
}

export const tutor = {
  toggle(open = !state.open) {
    set({ open, error: '' });
    publish();
  },
  tab(tab: State['tab']) {
    set({ tab });
    publish();
  },
  /** The position on the board now, for opening it elsewhere. */
  onBoard: () => (state.branch ? currentNode(state.branch) : shown)?.fen ?? state.fen,
  point: (target: State['target']) => set({ target }),

  /** Resolves with whether the question has been taken. */
  async ask(text: string): Promise<boolean> {
    set({ busy: true, error: '' });
    try {
      await flush();
      await call('POST', 'tutor/ask', { text, page });
      return true;
    } catch (reason) {
      set({ busy: false, error: (reason as Error).message });
      return false;
    }
  },
  stop: () => void call('POST', 'tutor/stop').catch(() => {}),
  reset: () => void call('POST', 'tutor/reset').catch(() => {}),

  /** Claude takes a side. Where the screen has rules of its own, the game goes on in a branch. */
  setSide(side: Side | null) {
    asked = '';
    if (side && !state.branch && !screen?.setTree && state.fen) openBranch(createTree(state.fen));
    set({ side, error: '' });
    refresh();
  },
  /** Asks again for a move that did not come. */
  retry() {
    asked = '';
    set({ error: '' });
    void claudeMoves();
  },

  /** A move on the board of the branch. */
  play: (move: MoveInput) => changeTree((tree) => playMove(tree, move) ?? tree),
  change: changeTree,
  select: (id: string) => changeTree((tree) => goTo(tree, id)),
  /** A move from a text: it is made on the board if it fits there, otherwise in a branch. */
  follow(move: TextMove) {
    set({ target: null });
    const tree = state.branch ?? (screen?.setTree && screen.tree);
    if (tree && state.fen && same(state.fen, move.before)) return changeTree((old) => playMove(old, moveSquares(move.uci)) ?? old);
    // A move that is already in the branch is shown there.
    const known = state.branch && Object.values(state.branch.nodes).find((node) => same(node.fen, move.fen));
    if (known) return changeTree((old) => goTo(old, known.id));
    const parent = state.branch && Object.values(state.branch.nodes).find((node) => same(node.fen, move.before));
    const from = parent ? goTo(state.branch!, parent.id) : createTree(move.before);
    openBranch(playMove(from, moveSquares(move.uci)) ?? from, parent ? branchId : undefined);
    refresh();
  },
  /** Shows on the board what an answer has drawn, or takes it away again. */
  draw(drawing: Drawing) {
    if (state.drawing?.fen === drawing.fen && state.fen && same(state.fen, drawing.fen)) return set({ drawing: null });
    set({ drawing: bold(drawing) });
    if (state.fen && same(state.fen, drawing.fen)) return;
    const known = state.branch && Object.values(state.branch.nodes).find((node) => same(node.fen, drawing.fen));
    if (known) return changeTree((old) => goTo(old, known.id));
    openBranch(createTree(drawing.fen));
    refresh();
  },
  /** Opens a lesson Claude has made. The way back leads to this screen and this conversation. */
  openLesson({ course, id }: NonNullable<Message['lesson']>) {
    talkedAt = visitNow();
    set({ open: false });
    go(href('lessons', course, id));
  },
  /** Goes on with a branch from where it was left. */
  resume({ id, tree, side, orientation }: KeptBranch) {
    asked = '';
    openBranch(tree, id, { side, orientation, drawing: null, error: '' });
    refresh();
  },
  /** Removes a kept branch for good. */
  forget(id: string) {
    const kept = state.kept.filter((branch) => branch.id !== id);
    set({ kept });
    save('branches', kept);
  },
  /** Back to the game or lesson under the branch, which is kept. */
  leave() {
    keep();
    set({ branch: null, side: null, drawing: null });
    refresh();
  },
};

/** For the screen with the board: tells the teacher what is going on. */
export function useScreen(next: Screen) {
  useLayoutEffect(() => {
    screen = next;
    refresh();
  }, [next.title, next.note, next.tree]);
  // The latest function, without telling anyone about it.
  useLayoutEffect(() => void (screen = next));
  // A layout effect, so that the old screen is gone before the new one reports.
  useLayoutEffect(() => {
    connect();
    if (talkedAt && talkedAt === visitNow()) {
      talkedAt = '';
      set({ open: true });
    }
    return () => {
      keep();
      screen = shown = null;
      asked = '';
      set({ branch: null, side: null, drawing: null, target: null });
      refresh();
    };
  }, []);
}

/** For the board: reports its position and returns what the teacher has drawn on it. */
export function useOnBoard(fen: string, lastMove: string | undefined, orientation: Side): { arrows: BoardArrow[]; marks: BoardMark[] } {
  useEffect(() => {
    // The board of the branch is not the one of the screen.
    if (state.branch && same(currentNode(state.branch).fen, fen)) return;
    shown = { fen, lastMove, orientation };
    if (orientation !== state.orientation) {
      set({ orientation });
      publish();
    }
    if (!screen?.tree) refresh();
  }, [fen, lastMove, orientation]);
  return useDrawn(fen);
}

/** What the teacher has drawn in this position, and what the player points at in a text. */
export function useDrawn(fen: string | null): { arrows: BoardArrow[]; marks: BoardMark[] } {
  const drawing = useTutor((all) => all.drawing);
  const target = useTutor((all) => all.target);
  const own = drawing && fen && same(drawing.fen, fen) ? drawing : null;
  const move = target?.move;
  return {
    arrows: [...(own?.arrows ?? []), ...(move ? [{ uci: move.uci, tone: 'text' as const, main: true }] : [])],
    marks: [...(own?.marks ?? []), ...(target?.square ? [{ square: target.square, tone: 'text' as const }] : [])],
  };
}
