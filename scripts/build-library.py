"""Собирает lessons/library.db.br (папку lessons создаёт npm run lessons): дебютную статистику, партии и задачи для работы без интернета.

Все источники опубликованы Lichess под CC0 (общественное достояние):
  https://huggingface.co/datasets/Lichess/standard-chess-games
  https://huggingface.co/datasets/Lichess/chess-puzzles
  https://huggingface.co/datasets/Lichess/chess-openings

pip install duckdb chess brotli
python scripts/build-library.py ПАПКА_С_PARQUET
В папке лежат файлы games-*.parquet, puzzles-*.parquet и openings.parquet из этих наборов.
Имена игроков в базу не попадают, остаётся только ссылка на партию.
"""

import hashlib
import json
import sqlite3
import sys
from collections import defaultdict
from multiprocessing import Pool
from pathlib import Path

import brotli
import chess
import duckdb

PLIES = 24  # глубина дебютной статистики
MIN_GAMES = 5  # позиции, которые встретились реже, не храним
MAX_MOVES = 12  # ходов на позицию
BANDS = [1300, 1700, 2100]  # границы среднего рейтинга Lichess
OUT = Path(__file__).resolve().parent.parent / "lessons" / "library.db.br"

SCHEMA = """
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE positions (hash INTEGER PRIMARY KEY, moves TEXT NOT NULL);
CREATE TABLE openings (
  id INTEGER PRIMARY KEY, hash INTEGER NOT NULL, eco TEXT NOT NULL, name TEXT NOT NULL, moves TEXT NOT NULL, games INTEGER NOT NULL
);
CREATE TABLE games (
  id TEXT PRIMARY KEY, opening TEXT NOT NULL, band INTEGER NOT NULL, white INTEGER NOT NULL, black INTEGER NOT NULL,
  result TEXT NOT NULL, date TEXT NOT NULL, clock TEXT NOT NULL, plies INTEGER NOT NULL, moves TEXT NOT NULL
) WITHOUT ROWID;
CREATE TABLE puzzles (
  id TEXT PRIMARY KEY, fen TEXT NOT NULL, moves TEXT NOT NULL, rating INTEGER NOT NULL,
  themes TEXT NOT NULL, openings TEXT NOT NULL, game TEXT NOT NULL
) WITHOUT ROWID;
"""
INDEXES = """
CREATE INDEX openings_hash ON openings (hash);
CREATE INDEX games_opening ON games (opening, band);
CREATE INDEX puzzles_rating ON puzzles (rating);
"""


def key_hash(key: str) -> int:
    """48 бит: помещается в обычное число JavaScript. Та же функция есть в server/library.mjs."""
    return int.from_bytes(hashlib.sha256(key.encode()).digest()[:6], "big")


def position_key(board: chess.Board) -> str:
    return " ".join(board.fen().split(" ")[:4])


def load_games(db: duckdb.DuckDBPyConnection, folder: Path) -> None:
    band = " + ".join(f"((WhiteElo + BlackElo) / 2 >= {limit})::INT" for limit in BANDS)
    db.sql(f"""
        CREATE TABLE raw AS
        SELECT split_part(Site, '/', 4) AS id, Opening AS opening, {band} AS band, WhiteElo AS white, BlackElo AS black,
               Result AS result, UTCDate::VARCHAR AS date, TimeControl AS clock, Termination AS ending,
               string_split(trim(regexp_replace(regexp_replace(regexp_replace(
                 movetext, '\\{{[^}}]*\\}}', '', 'g'), '\\d+\\.+|[?!]|(1-0|0-1|1/2-1/2)$', '', 'g'), '\\s+', ' ', 'g')), ' ') AS moves
        FROM '{folder}/games-*.parquet'
        WHERE TimeControl LIKE '%+%' AND Termination IN ('Normal', 'Time forfeit') AND Result IN ('1-0', '0-1', '1/2-1/2')
          AND WhiteElo IS NOT NULL AND BlackElo IS NOT NULL
          AND split_part(TimeControl, '+', 1)::INT + 40 * split_part(TimeControl, '+', 2)::INT >= 180
    """)
    db.sql("DELETE FROM raw WHERE len(moves) < 10")


def count_lines(db: duckdb.DuckDBPyConnection) -> dict[str, list]:
    """Начало партии (ходы через пробел) -> [(ход, диапазон, победы белых, ничьи, победы чёрных)]."""
    lines = defaultdict(list)
    for ply in range(PLIES):
        rows = db.sql(f"""
            WITH t AS (SELECT array_to_string(moves[1:{ply}], ' ') AS line, moves[{ply + 1}] AS move, band, result
                       FROM raw WHERE len(moves) > {ply}),
                 c AS (SELECT line, move, band, count(*) FILTER (result = '1-0') AS w, count(*) FILTER (result = '1/2-1/2') AS d,
                              count(*) FILTER (result = '0-1') AS b FROM t GROUP BY ALL)
            SELECT line, move, band, w, d, b FROM c QUALIFY sum(w + d + b) OVER (PARTITION BY line) >= {MIN_GAMES}
        """).fetchall()
        for line, *row in rows:
            lines[line].append(row)
    return lines


def hash_lines(lines: list[str]) -> list[int]:
    """Строки отсортированы, поэтому соседние начинаются одинаково и доску не нужно собирать заново."""
    board, played, result = chess.Board(), [], []
    for line in lines:
        moves = line.split()
        same = 0
        while same < min(len(played), len(moves)) and played[same] == moves[same]:
            same += 1
        while len(played) > same:
            board.pop()
            played.pop()
        for san in moves[same:]:
            board.push_san(san)
            played.append(san)
        result.append(key_hash(position_key(board)))
    return result


def positions(lines: dict[str, list]):
    order = sorted(lines)
    chunks = [order[i : i + 5000] for i in range(0, len(order), 5000)]
    merged = defaultdict(lambda: defaultdict(lambda: [[0, 0, 0] for _ in range(len(BANDS) + 1)]))
    with Pool() as pool:
        for chunk, hashes in zip(chunks, pool.imap(hash_lines, chunks)):
            for line, position in zip(chunk, hashes):
                for move, band, w, d, b in lines[line]:
                    cell = merged[position][move][band]
                    cell[0] += w
                    cell[1] += d
                    cell[2] += b
    for position, moves in sorted(merged.items()):
        top = sorted(moves.items(), key=lambda item: -sum(map(sum, item[1])))[:MAX_MOVES]
        # «e4 1/0/2 5/1/3 …»: победы белых, ничьи, победы чёрных по диапазонам рейтинга.
        yield position, ";".join(f"{san} " + " ".join("/".join(map(str, c)) if any(c) else "-" for c in cells) for san, cells in top)


def openings(db: duckdb.DuckDBPyConnection, folder: Path):
    counts = dict(db.sql("SELECT opening, count(*) FROM raw GROUP BY 1").fetchall())
    for eco, name, uci in db.sql(f"SELECT eco, name, uci FROM '{folder}/openings.parquet' ORDER BY eco, name, uci").fetchall():
        board, sans = chess.Board(), []
        for text in uci.split():
            move = chess.Move.from_uci(text)
            sans.append(board.san(move))
            board.push(move)
        yield key_hash(position_key(board)), eco, name, " ".join(sans), counts.get(name, 0)


def sample_games(db: duckdb.DuckDBPyConnection):
    """Для каждого дебюта: сильнейшие партии и короткие победы игроков послабее."""
    return db.sql(f"""
        SELECT id, opening, band, white, black, result, date, clock, len(moves), array_to_string(moves, ' ')
        FROM raw WHERE ending = 'Normal' AND opening IS NOT NULL AND opening != '?' AND len(moves) >= 20
          AND (band = {len(BANDS)} OR (result != '1/2-1/2' AND len(moves) <= 70 AND abs(white - black) <= 150))
        QUALIFY row_number() OVER (PARTITION BY opening, band ORDER BY
          CASE WHEN band = {len(BANDS)} THEN -(white + black) ELSE len(moves) END, id) <= CASE WHEN band = {len(BANDS)} THEN 30 ELSE 12 END
        ORDER BY opening, id
    """).fetchall()


def puzzles(db: duckdb.DuckDBPyConnection, folder: Path):
    """Проверенные многими игроками задачи: поровну по рейтингу, с запасом по дебютам и редким темам."""
    return db.sql(f"""
        WITH good AS (
          SELECT *, hash(PuzzleId) AS lot FROM '{folder}/puzzles-*.parquet'
          WHERE Popularity >= 85 AND NbPlays >= 300 AND RatingDeviation <= 100 AND Rating BETWEEN 500 AND 2400
        ),
        by_rating AS (SELECT PuzzleId FROM good QUALIFY row_number() OVER (PARTITION BY Rating // 100 ORDER BY lot) <= 2000),
        by_opening AS (
          SELECT PuzzleId FROM (SELECT PuzzleId, lot, Rating, unnest(OpeningTags) AS tag FROM good)
          QUALIFY row_number() OVER (PARTITION BY tag, Rating // 400 ORDER BY lot) <= 40),
        by_theme AS (
          SELECT PuzzleId FROM (SELECT PuzzleId, lot, Rating, unnest(Themes) AS tag FROM good)
          QUALIFY row_number() OVER (PARTITION BY tag, Rating // 400 ORDER BY lot) <= 200)
        SELECT PuzzleId, FEN, Moves, Rating, array_to_string(Themes, ' '), coalesce(array_to_string(OpeningTags, ' '), ''), GameId
        FROM good WHERE PuzzleId IN (FROM by_rating UNION FROM by_opening UNION FROM by_theme) ORDER BY PuzzleId
    """).fetchall()


def main(folder: Path) -> None:
    db = duckdb.connect()
    load_games(db, folder)
    total, first, last = db.sql("SELECT count(*), min(date), max(date) FROM raw").fetchall()[0]
    print("партий в статистике:", total, flush=True)

    raw = folder / "library.db"
    raw.unlink(missing_ok=True)
    out = sqlite3.connect(raw)
    out.execute("PRAGMA page_size = 8192")
    out.executescript(SCHEMA)
    counts = {"countedGames": total}
    for table, columns, rows in [
        ("positions", 2, positions(count_lines(db))),
        ("openings (hash, eco, name, moves, games)", 5, openings(db, folder)),
        ("games", 10, sample_games(db)),
        ("puzzles", 7, puzzles(db, folder)),
    ]:
        name = table.split()[0]
        counts[name] = out.executemany(f"INSERT INTO {table} VALUES ({','.join('?' * columns)})", rows).rowcount
        print(name, counts[name], flush=True)
    meta = {
        **counts,
        "bands": BANDS,
        "from": first,
        "to": last,
        "license": "CC0-1.0",
        "sources": [f"https://huggingface.co/datasets/Lichess/{name}" for name in ("standard-chess-games", "chess-puzzles", "chess-openings")],
    }
    out.executemany("INSERT INTO meta VALUES (?, ?)", [(k, json.dumps(v)) for k, v in meta.items()])
    out.executescript(INDEXES)
    out.commit()
    out.execute("VACUUM")
    out.close()

    data = raw.read_bytes()
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_bytes(brotli.compress(data, quality=9, lgwin=24))
    print(f"{len(data) / 1e6:.0f} МБ, сжато {OUT.stat().st_size / 1e6:.1f} МБ")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
