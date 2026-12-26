export interface NewMove {
  fen: string;
  uci: string;
  san: string;
  after: string;
  assisted: boolean;
}

export interface NewGame {
  id: string;
  source: 'maia' | 'import' | 'task' | 'puzzle';
  playedAt: string;
  side: 'white' | 'black';
  opponent: string;
  result: string;
  /** Time control, such as «5+0». */
  clock?: string;
}
