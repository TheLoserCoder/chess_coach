import type { LucideIcon } from 'lucide-react';
import type { SettingsProps } from './Play';
import { Empty } from './kit';

export function NextLesson(_: { icon: LucideIcon }) {
  return null;
}

export function Lessons(_: SettingsProps & { path: string[] }) {
  return (
    <main className="page">
      <h1>Уроки</h1>
      <Empty text="Первый курс, контратака Тракслера, уже готовится." />
    </main>
  );
}
