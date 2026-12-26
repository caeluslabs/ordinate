import navigation from '../.generated/navigation.json';
import type { demos } from '../../src/docs/demos';

interface Link {
  id: string;
  group: string;
  title: string;
  href: string;
  chart?: keyof typeof demos;
}

export function menu(path: string) {
  const version = path.startsWith('/docs/v/') ? path.split('/')[3]! : 'next';
  const entries = (navigation as Record<string, Link[]>)[version] ?? [];
  const current = entries.find((page) => page.href === path);
  const charts = version === 'next' && (current?.id === 'charts' || Boolean(current?.chart));
  const groups = new Map<string, Link[]>();
  for (const item of entries) {
    if (Boolean(item.chart) !== charts) continue;
    if (!groups.has(item.group)) groups.set(item.group, []);
    groups.get(item.group)!.push(item);
  }
  return { version, current, charts, home: entries[0]?.href ?? '/docs/', groups: [...groups] };
}
