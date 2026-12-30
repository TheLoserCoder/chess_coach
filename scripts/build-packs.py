"""Собирает lessons/packs/*.txt.br: добавку к библиотеке по отдельным дебютам.

Общая библиотека (build-library.py) мелко охватывает всё, а здесь те же открытые данные Lichess (CC0)
просмотрены в несколько раз глубже, но только по дебютам, которые учит тренажёр. Каждый дебют лежит в своём файле:
новый дебют добавляет в репозиторий один небольшой файл и не трогает остальные.

pip install duckdb chess brotli
python scripts/build-packs.py extract games.parquet выжимка/имя.parquet   # для каждого файла партий
node scripts/mine-puzzles.mjs traxler задачи/                             # для дебютов без меток у Lichess, после первой сборки
python scripts/build-packs.py build выжимка/ ПАПКА_С_PUZZLES задачи/ [дебют ...]

Строки файла: M (название, просмотрено партий), P (позиция: хеш, число партий, ходы), G (партия), Z (задача), поля через табуляцию.
"""

import importlib
import json
import re
import sqlite3
import sys
import tempfile
from collections import defaultdict
from pathlib import Path

import brotli
import duckdb

library = importlib.import_module("build-library")
OUT = library.OUT.parent / "packs"
PLIES = 30
MAX_POSITIONS = 25_000
MIN_GAMES = 5
# Партий на диапазон рейтинга: больше всего на уровне ученика.
GAMES = [1500, 1500, 700, 400]
PUZZLES_PER_200 = 500

# Начало партии и метки задач Lichess.
PACKS = {
    "traxler": (r"e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 Bc5", None),
    "scholars-mate": (r"e4 e5 (Qh5|Qf3|Bc4 \S+ (Qh5|Qf3))", "Wayward_Queen|Napoleon"),
    "scandinavian": (r"e4 d5", "^Scandinavian"),
    "french": (r"e4 e6", "^French"),
    "london": (r"(d4 \S+ (Bf4|Nf3 \S+ Bf4)|Nf3 d5 d4 \S+ Bf4)", "London"),
    "kings-gambit": (r"e4 e5 f4", "^Kings_Gambit"),
    "italian": (r"e4 e5 Nf3 Nc6 Bc4", "^Italian_Game"),
    "ruy-lopez": (r"e4 e5 Nf3 Nc6 Bb5", "^Ruy_Lopez"),
    "najdorf": (r"e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6", "Najdorf"),
    "dragon": (r"e4 c5 Nf3 (d6 d4 cxd4 Nxd4 Nf6 Nc3 g6|Nc6 d4 cxd4 Nxd4 g6)", "Dragon"),
    "indian": (r"d4 Nf6 c4 (g6|e6)", "^(Kings_Indian_Defense|Nimzo-Indian|Queens_Indian|Grunfeld)"),
    "danish": (r"e4 e5 d4 exd4 c3", "^Danish"),
    "latvian": (r"e4 e5 Nf3 f5", "^Latvian"),
    "rousseau": (r"e4 e5 Nf3 Nc6 Bc4 f5", "Rousseau"),
    "halloween": (r"e4 e5 Nf3 (Nc6 Nc3 Nf6|Nf6 Nc3 Nc6) Nxe5", "Halloween"),
    "nakhmanson": (r"e4 e5 Nf3 (Nc6 Bc4 Nf6 d4 exd4|Nc6 d4 exd4 Bc4 Nf6) O-O Nxe4 Nc3", None),
    "scotch-gambit": (r"e4 e5 Nf3 Nc6 (d4 exd4 Bc4|Bc4 \S+ d4)", "Scotch_Gambit"),
    "wing-gambit": (r"e4 (c5 b4|c5 Nf3 \S+ b4|e6 Nf3 d5 e5 c5 b4)", "Wing_Gambit"),
    "alien": (r"e4 c6 d4 d5 (Nc3|Nd2) dxe4 Nxe4 Nf6 Ng5 h6 Nxf7", "Alien"),
    "caro-kann": (r"e4 c6", "^Caro-Kann"),
    "queens-gambit": (r"d4 d5 c4", "^Queens_Gambit"),
    "albin": (r"d4 d5 c4 e5", "Albin"),
    "catalan": (r"d4 (Nf6 c4 e6 g3|Nf6 c4 e6 Nf3 d5 g3|d5 c4 e6 g3|d5 c4 e6 Nf3 Nf6 g3)", "^Catalan"),
    "vienna": (r"e4 e5 Nc3", "^Vienna_Game"),
    "budapest": (r"d4 Nf6 c4 e5", "Budapest"),
    "stafford": (r"e4 e5 Nf3 Nf6 Nxe5 Nc6", "Stafford"),
    "evans": (r"e4 e5 Nf3 Nc6 Bc4 Bc5 b4", "Evans_Gambit"),
    "blumenfeld": (r"d4 Nf6 (c4 e6 Nf3|Nf3 e6 c4) c5", "Blumenfeld_Countergambit"),
    "chigorin": (r"d4 d5 c4 Nc6", "Chigorin"),
    "englund": (r"d4 e5", "Englund"),
    "fajarowicz": (r"d4 Nf6 c4 e5 dxe5 Ne4", "Fajarowicz"),
    "benoni": (r"d4 (Nf6 c4 c5|c5)", "^(Benoni|Benko)"),
    "reti": (r"Nf3 d5 (c4|g3|b3)", "^(Reti|Kings_Indian_Attack)"),
    "polish": (r"b4", "^Polish_Opening"),
    "bird": (r"f4", "^Bird"),
    "larsen": (r"b3", "^Nimzo-Larsen"),
    "trompowsky": (r"d4 Nf6 Bg5", "^Trompowsky"),
}


def extract(source: str, out: str) -> None:
    """Оставляет из файла Lichess только партии нужных дебютов."""
    any_start = "|".join(start for start, _ in PACKS.values())
    clean = r"trim(regexp_replace(regexp_replace(regexp_replace({}, '\{{[^}}]*(\}}|$)', '', 'g'), '\d+\.+|[?!]|(1-0|0-1|1/2-1/2)$', '', 'g'), '\s+', ' ', 'g'))"
    db = duckdb.connect()
    db.sql(f"""COPY (
        SELECT split_part(Site, '/', 4) AS id, Opening AS opening, WhiteElo AS white, BlackElo AS black, Result AS result,
               UTCDate::VARCHAR AS date, TimeControl AS clock, Termination AS ending, {clean.format('movetext')} AS moves
        FROM '{source}'
        WHERE TimeControl LIKE '%+%' AND Termination IN ('Normal', 'Time forfeit') AND Result IN ('1-0', '0-1', '1/2-1/2')
          AND WhiteElo IS NOT NULL AND BlackElo IS NOT NULL
          AND split_part(TimeControl, '+', 1)::INT + 40 * split_part(TimeControl, '+', 2)::INT >= 180
          AND regexp_matches({clean.format('left(movetext, 900)')}, '^({any_start})( |$)')
    ) TO '{out}' (FORMAT parquet, COMPRESSION zstd)""")


def load(folder: str, start: str) -> duckdb.DuckDBPyConnection:
    db = duckdb.connect()
    band = " + ".join(f"((white + black) / 2 >= {limit})::INT" for limit in library.BANDS)
    db.sql(f"""CREATE TABLE raw AS SELECT * EXCLUDE (moves), {band} AS band, moves AS text, string_split(moves, ' ') AS moves
               FROM '{folder}/*.parquet' WHERE regexp_matches(moves, '^{start} ')""")
    return db


def positions(db: duckdb.DuckDBPyConnection, start: str):
    """Позиции после начала дебюта. Более ранние пропускаем: здесь нет партий, которые свернули в сторону."""
    lines = defaultdict(list)
    defined = re.compile(f"^{start}( |$)")
    for ply in range(PLIES):
        rows = db.sql(f"""
            WITH c AS (SELECT array_to_string(moves[1:{ply}], ' ') AS line, moves[{ply + 1}] AS move, band,
                              count(*) FILTER (result = '1-0') AS w, count(*) FILTER (result = '1/2-1/2') AS d, count(*) FILTER (result = '0-1') AS b
                       FROM raw WHERE len(moves) > {ply} GROUP BY ALL)
            SELECT * FROM c QUALIFY sum(w + d + b) OVER (PARTITION BY line) >= {MIN_GAMES}
        """).fetchall()
        for line, *row in rows:
            if defined.match(line):
                lines[line].append(row)
    total = {line: sum(w + d + b for _, _, w, d, b in rows) for line, rows in lines.items()}
    # Позиции, где сходятся разные порядки ходов, складываются, поэтому берём строк с запасом.
    kept = sorted(total, key=lambda line: (-total[line], line))[: MAX_POSITIONS * 5 // 4]
    found = [(position, text, count(text)) for position, text in library.positions({line: lines[line] for line in kept})]
    return sorted(sorted(found, key=lambda row: -row[2])[:MAX_POSITIONS])


def count(moves: str) -> int:
    return sum(int(n) for n in re.findall(r"\d+(?=/)|(?<=/)\d+", re.sub(r"(^|;)\S+ ", " ", moves)))


def games(db: duckdb.DuckDBPyConnection):
    """Партии поровну по всем вариантам дебюта; ниже 2100 только с результатом и не слишком длинные."""
    top = len(library.BANDS)
    limit = " ".join(f"WHEN {band} THEN {n}" for band, n in enumerate(GAMES))
    return db.sql(f"""
        WITH ranked AS (
          SELECT *, row_number() OVER (PARTITION BY opening, band ORDER BY hash(id)) AS turn FROM raw
          WHERE ending = 'Normal' AND len(moves) >= 20 AND (band = {top} OR (result != '1/2-1/2' AND len(moves) <= 80 AND abs(white - black) <= 200)))
        SELECT id, opening, band, white, black, result, date, clock, len(moves), text FROM ranked
        QUALIFY row_number() OVER (PARTITION BY band ORDER BY turn, id) <= CASE band {limit} END ORDER BY opening, text
    """).fetchall()


def puzzles(folder: str, tags: str | None):
    if not tags:
        return []
    return duckdb.sql(f"""
        SELECT PuzzleId, FEN, Moves, Rating, array_to_string(Themes, ' '), array_to_string(OpeningTags, ' '), GameId
        FROM '{folder}/puzzles-*.parquet'
        WHERE len(list_filter(OpeningTags, lambda tag: regexp_matches(tag, '{tags}'))) > 0
          AND Popularity >= 80 AND NbPlays >= 100 AND RatingDeviation <= 110 AND Rating BETWEEN 500 AND 2199
        QUALIFY row_number() OVER (PARTITION BY Rating // 200 ORDER BY Popularity // 5 DESC, hash(PuzzleId)) <= {PUZZLES_PER_200}
        ORDER BY Rating, PuzzleId
    """).fetchall()


def mined(folder: str, name: str):
    """Задачи, которые scripts/mine-puzzles.mjs нашёл движком в партиях. Рейтинга у них нет, поэтому 0."""
    rows = [row for file in sorted(Path(folder).glob(f"{name}.*")) for row in json.loads(file.read_text())]
    # Одна и та же комбинация встречается во многих партиях.
    return list({" ".join([row[1].split(" ")[0], *row[2].split()[1:]]): row for row in reversed(rows)}.values())


def base_ids() -> tuple[set, set]:
    """Партии и задачи, которые уже есть в общей библиотеке."""
    with tempfile.NamedTemporaryFile(suffix=".db") as file:
        file.write(brotli.decompress(library.OUT.read_bytes()))
        file.flush()
        db = sqlite3.connect(file.name)
        result = tuple({row[0] for row in db.execute(f"SELECT id FROM {table}")} for table in ("games", "puzzles"))
        db.close()
        return result


def build_one(name: str, folder: str, puzzle_folder: str, mined_folder: str, known_games: set, known_puzzles: set) -> str:
    start, tags = PACKS[name]
    db = load(folder, start)
    total = db.sql("SELECT count(*) FROM raw").fetchall()[0][0]
    rows = {
        "P": [(position, n, moves) for position, moves, n in positions(db, start)],
        "G": [row for row in games(db) if row[0] not in known_games],
        "Z": [row for row in puzzles(puzzle_folder, tags) if row[0] not in known_puzzles] + mined(mined_folder, name),
    }
    text = "\n".join([f"M\t{name}\t{total}"] + ["\t".join(map(str, (kind, *row))) for kind, list_ in rows.items() for row in list_]) + "\n"
    file = OUT / f"{name}.txt.br"
    file.write_bytes(brotli.compress(text.encode(), quality=11, lgwin=24))
    return f"{name}: партий просмотрено {total}, " + ", ".join(f"{kind} {len(list_)}" for kind, list_ in rows.items()) + f", {file.stat().st_size / 1e6:.2f} МБ"


def main(command: str, *args: str) -> None:
    if command == "extract":
        return extract(*args)
    folder, puzzle_folder, mined_folder, *names = args
    OUT.mkdir(exist_ok=True)
    known = base_ids()
    for name in names or PACKS:
        print(build_one(name, folder, puzzle_folder, mined_folder, *known), flush=True)


if __name__ == "__main__":
    main(*sys.argv[1:])
