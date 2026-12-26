/** Files of a ZIP archive that `wanted` asks for by their path. Encrypted ones and unknown packings are left out. */
export async function unzip(archive: Blob, wanted: (path: string) => boolean, maxSize = 10_000_000): Promise<{ path: string; file: Blob }[]> {
  const bytes = new Uint8Array(await archive.arrayBuffer());
  const view = new DataView(bytes.buffer);
  // The table of contents is at the end, behind a comment of any length up to 64 KB.
  let end = bytes.length - 22;
  while (end >= 0 && end > bytes.length - 22 - 65_536 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50) throw new Error('Это не архив ZIP.');
  const files: { path: string; file: Blob }[] = [];
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0 && at + 46 <= bytes.length && view.getUint32(at, true) === 0x02014b50; left--) {
    const [flags, method] = [view.getUint16(at + 8, true), view.getUint16(at + 10, true)];
    const [packed, size] = [view.getUint32(at + 20, true), view.getUint32(at + 24, true)];
    const [nameLength, extra, comment] = [view.getUint16(at + 28, true), view.getUint16(at + 30, true), view.getUint16(at + 32, true)];
    const start = view.getUint32(at + 42, true);
    const path = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)).replaceAll('\\', '/');
    at += 46 + nameLength + extra + comment;
    if (path.endsWith('/') || flags & 1 || size > maxSize || (method !== 0 && method !== 8) || !wanted(path)) continue;
    // The name in front of the data can be followed by other fields than the one in the table.
    const from = start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true);
    const data = new Blob([bytes.subarray(from, from + packed)]);
    files.push({ path, file: method === 0 ? data : await new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob() });
  }
  return files;
}
