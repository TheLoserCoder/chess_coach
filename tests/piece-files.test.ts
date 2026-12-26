import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { PIECE_KEYS, pieceOf, sortPieces } from '../src/lib/piece-files';
import { unzip } from '../src/lib/zip';

describe('a piece is known by the name of its file', () => {
  it.each([
    ['wK.svg', 'wK'], ['bn.png', 'bN'], ['bb.png', 'bB'], ['bw.png', 'wB'], ['kw.png', 'wK'], ['WP@2x.png', 'wP'],
    ['white_king.png', 'wK'], ['BlackKnight.svg', 'bN'], ['w-queen.png', 'wQ'], ['rook_b.png', 'bR'], ['white-n.png', 'wN'],
    ['Chess_klt45.svg', 'wK'], ['Chess_ndt45.svg', 'bN'], ['белый слон.png', 'wB'], ['Чёрная ладья.png', 'bR'],
    ['white/pawn.png', 'wP'], ['set/black/q.svg', 'bQ'], ['b/k.png', 'bK'],
  ])('%s', (path, key) => expect(pieceOf(path)).toBe(key));

  it.each(['board.png', 'king.png', 'readme.svg', 'white.png'])('%s is none', (path) => expect(pieceOf(path)).toBeUndefined());
});

describe('sets', () => {
  it('go by folders, with White and Black put together', () => {
    const files = [
      ...PIECE_KEYS.map((key) => ({ path: `pack/alpha/${key}.svg`, file: key })),
      ...PIECE_KEYS.filter((key) => key !== 'bP').map((key) => ({ path: `pack/beta/${key[0] === 'w' ? 'white' : 'black'}/${key[1]}.svg`, file: key })),
      { path: 'pack/board.png', file: 'x' },
    ];
    const sets = sortPieces(files);
    expect(sets.map(({ name, missing }) => [name, missing])).toEqual([['alpha', []], ['beta', ['bP']]]);
    expect(sets[1].files.bK).toBe('bK');
  });
});

/** A small archive as other programs write it: extra field in front of the data, comment at the end. */
function zip(files: [string, string, boolean][]): Blob {
  const [body, table]: Buffer[][] = [[], []];
  let offset = 0;
  for (const [name, text, packed] of files) {
    const [title, raw] = [Buffer.from(name), Buffer.from(text)];
    const data = packed ? deflateRawSync(raw) : raw;
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(title.length, 26);
    head.writeUInt16LE(4, 28);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(packed ? 8 : 0, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(title.length, 28);
    entry.writeUInt32LE(offset, 42);
    body.push(head, title, Buffer.alloc(4), data);
    table.push(entry, title);
    offset += 34 + title.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(3, 20);
  return new Blob([Buffer.concat([...body, ...table, end, Buffer.from('hi!')])]);
}

describe('an archive', () => {
  it('gives the files that are asked for', async () => {
    const archive = zip([['a/wK.svg', '<svg>'.repeat(50), true], ['a/белый конь.svg', 'plain', false], ['a/readme.txt', 'x', false]]);
    const files = await unzip(archive, (path) => path.endsWith('.svg'));
    expect(await Promise.all(files.map(async ({ path, file }) => [path, await file.text()]))).toEqual([['a/wK.svg', '<svg>'.repeat(50)], ['a/белый конь.svg', 'plain']]);
  });
  it('says when it is none', async () => {
    await expect(unzip(new Blob(['no']), () => true)).rejects.toThrow('ZIP');
  });
});
