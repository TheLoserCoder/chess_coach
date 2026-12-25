import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
// @ts-expect-error plain JS module of the server
import { appId, profileWith } from '../server/window.mjs';

test('the installed trainer is found by the id Chrome gives it', () => {
  // Taken from Chrome itself, which installed the trainer from this address.
  const id = appId('http://localhost:4300/');
  expect(id).toBe('dmagjpcmglhcfklagpknhapmgagooegc');
  const data = mkdtempSync(path.join(os.tmpdir(), 'coach-browser-'));
  try {
    mkdirSync(path.join(data, 'Default'));
    expect(profileWith(data, id)).toBeNull();
    mkdirSync(path.join(data, 'Profile 1', 'Web Applications', 'Manifest Resources', id), { recursive: true });
    expect(profileWith(data, id)).toBe('Profile 1');
    expect(profileWith(path.join(data, 'none'), id)).toBeNull();
  } finally {
    rmSync(data, { recursive: true });
  }
});
