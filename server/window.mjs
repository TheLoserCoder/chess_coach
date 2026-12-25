// The trainer installed as an app of the browser. Only an installed one may put its own bar in place of the window's title.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

const sha = (data) => createHash('sha256').update(data).digest();

/** The id Chrome and its relatives give to an installed app: a hash of a hash of its address, written with the letters a to p. */
export const appId = (address) =>
  [...sha(sha(address)).toString('hex').slice(0, 32)].map((digit) => String.fromCharCode(97 + parseInt(digit, 16))).join('');

/** The browser profile the app is installed in, or null. An unknown id would open nothing, so this is asked first. */
export function profileWith(userData, id) {
  if (!userData || !existsSync(userData)) return null;
  try {
    return readdirSync(userData).find((name) => existsSync(path.join(userData, name, 'Web Applications', 'Manifest Resources', id))) ?? null;
  } catch {
    return null;
  }
}
