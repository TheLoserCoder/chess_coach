// npm run lessons: puts the lessons of the branch `lessons` into the folder lessons, where the tests and tools look for them.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const folder = path.join(root, 'lessons');
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();

git(root, 'fetch', '--quiet', 'origin', '+refs/heads/lessons:refs/remotes/origin/lessons');
if (!existsSync(folder)) {
  git(root, 'worktree', 'prune');
  git(root, 'worktree', 'add', '--quiet', '--detach', folder, 'origin/lessons');
} else if (git(folder, 'status', '--porcelain') || git(folder, 'branch', '--show-current')) {
  console.log('В папке lessons идёт работа, поэтому она осталась как была.');
  process.exit();
} else git(folder, 'checkout', '--quiet', '--detach', 'origin/lessons');
console.log(`Уроки в папке lessons: ${git(folder, 'log', '-1', '--format=%h %s')}`);
