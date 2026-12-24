"""Builds the board pictures in src/textures from Poly Haven materials (https://polyhaven.com, CC0). Needs ffmpeg and numpy:

    python3 scripts/build-textures.py src/textures

A picture is grey and holds only the grain, one piece of material per square: the colours of the squares come from
the settings and are blended with it.
"""
import json
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

import numpy as np

SQUARE = 128
SIZE = 8 * SQUARE
target = Path(sys.argv[1])
cache = Path(tempfile.mkdtemp())
random = np.random.default_rng(3)
WHOLE = (0, 1024, 0, 1024)
# Inside one tile of the granite floor, away from the seams.
TILE = (10, 330, 10, 331)

# Name: light material, dark material, how strong their grain is, how much a square is reduced, difference between
# squares, the part of the photo to cut from, and which photos to turn so that the grain runs along the files.
BOARDS = {
    'walnut': ('white_maple_veneer', 'natural_walnut_veneer', (7, 17), 2, 2.5, WHOLE, (True, True)),
    'rosewood': ('olive_veneer', 'rosewood_veneer1', (9, 19), 2, 2.5, WHOLE, (True, False)),
    'oak': ('oak_veneer_01', 'oak_veneer_01', (12, 16), 2, 2.5, WHOLE, (False, False)),
    'marble': ('marble_rock_02', 'marble_rock_02', (8, 13), 4, 1.5, WHOLE, (False, False)),
    'granite': ('granite_tile_03', 'granite_tile_03', (12, 14), 2, 1, TILE, (False, False)),
    'leather': ('brown_leather', 'brown_leather', (12, 15), 2, 1, WHOLE, (False, False)),
    'linen': ('hessian_380', 'hessian_380', (13, 15), 2, 1, WHOLE, (False, False)),
}


def fetch(url):
    request = urllib.request.Request(url, headers={'User-Agent': 'build-textures'})
    return urllib.request.urlopen(request).read()


def material(name, turned):
    """A photo as brightness, with the same strength of grain for every material."""
    file = cache / f'{name}.jpg'
    if not file.exists():
        file.write_bytes(fetch(json.loads(fetch(f'https://api.polyhaven.com/files/{name}'))['Diffuse']['1k']['jpg']['url']))
    raw = subprocess.run(
        ['ffmpeg', '-v', 'error', '-i', file, '-vf', 'scale=1024:1024,format=gray', '-f', 'rawvideo', '-'],
        capture_output=True, check=True,
    ).stdout
    photo = np.frombuffer(raw, np.uint8).reshape(1024, 1024).astype(float)
    return (photo.T if turned else photo) / photo.std()


def piece(photo, reduce, area):
    side = SQUARE * reduce
    top, bottom, left, right = area
    y, x = random.integers(top, bottom - side + 1), random.integers(left, right - side + 1)
    cut = photo[y:y + side, x:x + side].reshape(SQUARE, reduce, SQUARE, reduce).mean((1, 3))
    cut = cut - cut.mean()
    return cut[:, ::-1] if random.random() < 0.5 else cut


for name, (light, dark, gains, reduce, vary, area, turned) in BOARDS.items():
    photos = [material(light, turned[0]), material(dark, turned[1])]
    board = np.zeros((SIZE, SIZE))
    for row in range(8):
        for column in range(8):
            kind = (row + column) % 2
            y, x = row * SQUARE, column * SQUARE
            board[y:y + SQUARE, x:x + SQUARE] = piece(photos[kind], reduce, area) * gains[kind] + random.normal(0, vary)
    subprocess.run(
        ['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', f'{SIZE}x{SIZE}', '-i', '-', '-c:v', 'libwebp', '-quality', '62', target / f'{name}.webp'],
        input=np.clip(128 + board, 30, 225).astype(np.uint8).tobytes(), check=True,
    )
