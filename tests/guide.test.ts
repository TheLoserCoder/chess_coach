import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module
import { pagesOnly, routeNames, toolNames } from '../server/api.mjs';
// @ts-expect-error plain JS module
import { createChecker } from '../server/claims.mjs';
// @ts-expect-error plain JS module
import { FIELDS, GROUPS, KINDS } from '../server/courses.mjs';
// @ts-expect-error plain JS module
import { guide } from '../server/guide.mjs';
// @ts-expect-error plain JS module
import { KINDS as MISTAKES } from '../server/judge.mjs';

const all: string = await guide.read('all');
const missing = (names: string[], text = all) => names.filter((name) => !text.includes(`\`${name}\``) && !text.includes(`\`${name}:`));

/** The guide goes to other agents, so it must keep up with the program. */
describe('the guide for agents', () => {
  it('describes every request an agent may send', () => {
    // «GET /api/courses/:id» stands in the guide as «GET /courses/:id», perhaps with a query.
    const known = (name: string) => {
      const [method, address] = name.split(' ');
      return [address, address.replace('/api', '')].some((form) => ['`', '?', ' '].some((end) => all.includes(`\`${method} ${form}${end}`)));
    };
    const elsewhere = ['GET /api/guide/:part', 'GET /api/mcp', 'POST /api/mcp', 'POST /api/live/tools/:name'];
    expect(routeNames.filter((name: string) => !pagesOnly.has(name) && !elsewhere.includes(name) && !known(name))).toEqual([]);
    expect([...pagesOnly].filter((name) => !routeNames.includes(name))).toEqual([]);
  });

  it('names no request that is gone', () => {
    const named = [...all.matchAll(/`(GET|POST|PUT|DELETE) (?:\/api)?(\/[^\s`?]+)/g)].map(([, method, address]) => [method, `/api${address}`]);
    const fits = (address: string, route: string) => {
      const [parts, wanted] = [address.split('/'), route.split('/')];
      return parts.length === wanted.length && wanted.every((part, i) => part.startsWith(':') || part === parts[i]);
    };
    expect(named.length).toBeGreaterThan(30);
    expect(named.filter(([method, address]) => !routeNames.some((name: string) => name.startsWith(`${method} `) && fits(address, name.split(' ')[1])))).toEqual([]);
  });

  it('describes every tool, every field of a lesson and every kind of mistake', async () => {
    expect(missing(toolNames)).toEqual([]);
    expect(missing(createChecker({}).names)).toEqual([]);
    expect(missing(Object.keys(MISTAKES))).toEqual([]);
    const lessons = await guide.read('lessons');
    expect(missing([...KINDS, ...GROUPS, ...Object.keys(FIELDS)], lessons)).toEqual([]);
    const fields = [...new Set((Object.values(FIELDS) as string[][]).flat())];
    expect(fields.filter((name) => !new RegExp(`\\b${name}\\b`).test(lessons))).toEqual([]);
  });

  it('names every file of the server and only files that exist', async () => {
    const architecture = await guide.read('architecture');
    expect(missing(readdirSync('server'), architecture)).toEqual([]);
    const files = [...all.matchAll(/`((?:server|src|content|tools|tests|docs|design|public)\/[\w./-]+)`/g)].map(([, file]) => file);
    expect(files.filter((file) => !existsSync(file))).toEqual([]);
  });

  it('is whole and reaches agents by every way', async () => {
    expect(readdirSync(guide.folder).sort()).toEqual([...guide.parts, 'prompt'].map((part) => `${part}.md`).sort());
    const skill = readFileSync('.claude/skills/chess-coach/SKILL.md', 'utf8');
    for (const part of guide.parts) expect(skill).toContain(`docs/agent/${part}.md`);
    const here = await guide.prompt('http://localhost:4173', true);
    expect(here).toContain(path.resolve('.'));
    expect(here).toContain('GET http://localhost:4173/api/guide');
    // A phone does not need to know where the trainer lies on the computer.
    expect(await guide.prompt('http://192.168.0.5:4173', false)).not.toMatch(/\{|папка приложения/i);
  });
});
